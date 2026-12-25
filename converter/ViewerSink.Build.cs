using System.Text.Json.Nodes;

namespace VrfConvert;

internal sealed partial class ViewerSink
{
    private readonly Dictionary<uint, List<Sample>> _tracks = new();

    public ConvertedReplay Build(string id, string mapPath, string branch, DateTime recordedAt)
    {
        var replay = new ConvertedReplay
        {
            Id = id, MapPath = mapPath, Branch = branch, RecordedAt = recordedAt, Duration = _lastTime,
        };

        BuildRounds();
        BuildPlayers();
        replay.Rounds = _rounds;
        replay.Tracks = _tracks;
        replay.Kills = BuildKills();
        replay.Spike = BuildSpike();
        AssignTeams(replay.Kills);
        replay.Players = _players.Values.Where(p => _tracks.ContainsKey(p.Guid)).OrderBy(p => p.Team).ThenBy(p => p.Dev).ToList();

        foreach (var (t, kind, ch) in _carrierRaw)
            replay.Carrier.Add(new JsonArray(R(t), kind, PsOfChar(ch)));

        foreach (var s in _shotsRaw)
        {
            var loc = s["location"];
            var dir = s["attack_vectors"]?.AsArray().FirstOrDefault();
            replay.Shots.Add(new JsonArray(
                R(Num(s["__t"])), Ref(s["firing_player_state"]),
                (int)Num(loc?["x"]), (int)Num(loc?["y"]),
                MathF.Round(Num(dir?["x"]), 3), MathF.Round(Num(dir?["y"]), 3),
                s["equippable"]?["name"]?.GetValue<string>() ?? ""));
        }

        // Players only: destroyed utility (Skye's dog, Sova's drone...) also reports damage.
        foreach (var d in _damage.Where(d => IsPlayerBody(Ref(d["Character"]))))
        {
            replay.Damage.Add(new JsonArray(
                R(Num(d["__t"])), PsOfChar(Ref(d["Character"])), Ref(d["DamagerPlayerState"]),
                (int)Num(d["DamageTaken"] ?? d["DamageDealt"]),
                d["DamageKilledTarget"]?.GetValue<bool>() == true ? 1 : 0,
                d["DamagedBone"]?.GetValue<string>() == "Head" ? 1 : 0));
        }

        foreach (var ab in _abilities.Values.Where(a => !IsMovingPawn(a.Guid)).OrderBy(a => a.T))
        {
            var row = new JsonArray(
                R(ab.T), ab.End is { } e ? R(e) : R(_lastTime), ab.Dev, ab.Name,
                (int)ab.X, (int)ab.Y, OwnerOf(ab), ab.Slot, ab.Yaw is { } yaw ? MathF.Round(yaw, 1) : null);
            if (ab.Shape is not null) row.Add(ab.Shape);
            replay.Abilities.Add(row);
        }
        AddLasers(replay.Abilities);

        replay.Pawns = BuildPawns();
        replay.Casts = BuildCasts();
        replay.State = BuildState(replay.Kills);
        replay.Stats = BuildStats(replay.Kills);
        replay.Blinds = BuildBlinds();
        replay.Reveals = BuildReveals();
        replay.Projectiles = BuildProjectiles();

        foreach (var (t, revived, reviver) in _revives)
            replay.Revives.Add(new JsonArray(R(t), PsOfAny(revived), PsOfAny(reviver)));

        return replay;
    }

    private static float R(float t) => MathF.Round(t, 2);

    // "Wushu_PC" is a player; "Smonk_PostDeath_PC", dogs, Boomba etc. are not.
    private static bool IsMainCharacter(CharInfo c) => c.Dev != "" && !c.Dev.Contains('_');

    private bool IsPlayerBody(uint charGuid) =>
        _chars.TryGetValue(charGuid, out var c) && c.PlayerState != 0 && IsMainCharacter(c);

    // Player state for a character; pawns (Gekko's Wingman, Skye's dog...) resolve to their owner.
    private uint PsOfChar(uint charGuid, int depth = 0)
    {
        if (charGuid == 0 || depth > 3) return 0;
        if (_chars.TryGetValue(charGuid, out var c) && c.PlayerState != 0) return c.PlayerState;
        return _abilities.TryGetValue(charGuid, out var ab) && ab.OwnerChar != charGuid
            ? PsOfChar(ab.OwnerChar, depth + 1)
            : 0;
    }

    private uint PsOfAny(uint guid) =>
        _players.ContainsKey(guid) ? guid : PsOfChar(guid);

    private void BuildRounds()
    {
        if (CurrentRound is { End: null } last) last.End = _lastTime;
        foreach (var round in _rounds)
        {
            if (!_roundResults.TryGetValue(round.Index, out var res)) continue;
            round.Winner = res["WinningTeam"]?.GetValue<string>();
            round.WinnerRole = res["WinningTeamRole"]?.GetValue<string>();
            round.Result = res["RoundResult"]?.GetValue<string>();
            foreach (var team in res["TeamResults"]?.AsArray() ?? [])
            {
                if (team?["TeamRole"]?.GetValue<string>() == "attacker")
                    round.Attacker = team["TeamName"]?.GetValue<string>();
            }
            // Older builds (e.g. 13.08) only record the winner's role.
            if (round.Attacker is null && round.Winner is { } winner && round.WinnerRole is { } role)
                round.Attacker = role == "attacker" ? winner : (winner == "Red" ? "Blue" : "Red");
        }
    }

    private void BuildPlayers()
    {
        // Characters the replay never tied to a player state are grouped under their own guid.
        foreach (var ch in _chars.Values.Where(c => c.Track.Count > 0 && IsMainCharacter(c)))
        {
            var psGuid = ch.PlayerState != 0 ? ch.PlayerState : ch.Guid;
            var player = Player(psGuid);
            if (!_tracks.TryGetValue(psGuid, out var track)) _tracks[psGuid] = track = new List<Sample>();
            track.AddRange(ch.Track);
        }

        foreach (var (psGuid, track) in _tracks)
        {
            track.Sort((a, b) => a.T.CompareTo(b.T));
            var dev = _chars.Values
                .Where(c => (c.PlayerState != 0 ? c.PlayerState : c.Guid) == psGuid && IsMainCharacter(c))
                .GroupBy(c => c.Dev)
                .OrderByDescending(gr => gr.Sum(c => c.Track.Count))
                .Select(gr => gr.Key)
                .FirstOrDefault();
            _players[psGuid].Dev = dev ?? "";
        }
    }

    private int RoundOf(float t)
    {
        for (var i = _rounds.Count - 1; i >= 0; i--)
            if (t >= _rounds[i].Start - 1f) return i;
        return _rounds.Count > 0 ? 0 : -1;
    }

    private Sample? PosAt(uint ps, float t)
    {
        if (!_tracks.TryGetValue(ps, out var track) || track.Count == 0) return null;
        int lo = 0, hi = track.Count - 1;
        while (lo < hi)
        {
            var mid = (lo + hi + 1) / 2;
            if (track[mid].T <= t) lo = mid; else hi = mid - 1;
        }
        return track[lo];
    }
}
