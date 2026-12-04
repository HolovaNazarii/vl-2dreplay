using System.Text.Json.Nodes;

namespace VrfConvert;

internal sealed partial class ViewerSink
{
    // The replay does not hand us a player's team directly, so it is inferred:
    // 1) whoever picks up / plants the spike is on that round's attacking team, whoever defuses is defending;
    // 2) remaining players take the opposite team of the players they killed or were killed by;
    // 3) anyone still unknown joins the team whose members stood closest at the first round start.
    private void AssignTeams(JsonArray kills)
    {
        var names = _rounds.SelectMany(r => new[] { r.Winner, r.Attacker }).Where(n => n is not null)
            .Distinct().Cast<string>().ToList();
        foreach (var res in _roundResults.Values)
            foreach (var t in res["TeamResults"]?.AsArray() ?? [])
                if (t?["TeamName"]?.GetValue<string>() is { } n && !names.Contains(n)) names.Add(n);
        if (names.Count < 2) names = ["Red", "Blue"];
        string Other(string team) => team == names[0] ? names[1] : names[0];

        var votes = new Dictionary<uint, Dictionary<string, int>>();
        void Vote(uint ps, string? team)
        {
            if (ps == 0 || team is null || !_tracks.ContainsKey(ps)) return;
            if (!votes.TryGetValue(ps, out var v)) votes[ps] = v = new();
            v[team] = v.GetValueOrDefault(team) + 1;
        }
        string? Attacker(float t) => RoundOf(t) is var r and >= 0 ? _rounds[r].Attacker : null;

        foreach (var (t, kind, ch) in _carrierRaw)
            if (kind == "pickup") Vote(PsOfChar(ch), Attacker(t));
        foreach (var e in _spikeRaw)
        {
            var t = Num(e["t"]);
            var fn = e["fn"]!.GetValue<string>();
            var p = e["p"];
            if (fn is "BombPlantStartRPC" or "BombPlantedRPC")
                Vote(PsOfAny(Ref(p?["Planter"] ?? p?["BombPlanter"])), Attacker(t));
            if (fn is "BombDefuseStartRPC" or "BombDefusedRPC" && Attacker(t) is { } att)
                Vote(PsOfAny(Ref(p?["Defuser"] ?? p?["DefusingCharacter"])), Other(att));
        }

        var team = new Dictionary<uint, string>();
        foreach (var (ps, v) in votes) team[ps] = v.OrderByDescending(kv => kv.Value).First().Key;

        for (var pass = 0; pass < 5; pass++)
        {
            foreach (var k in kills)
            {
                var killer = k!["k"]!.GetValue<uint>();
                var victim = k["v"]!.GetValue<uint>();
                if (killer == victim || killer == 0 || victim == 0) continue;
                if (team.TryGetValue(killer, out var kt) && !team.ContainsKey(victim)) team[victim] = Other(kt);
                else if (team.TryGetValue(victim, out var vt) && !team.ContainsKey(killer)) team[killer] = Other(vt);
            }
        }

        if (_rounds.Count > 0)
        {
            var t0 = _rounds[0].Start + 1f;
            foreach (var ps in _tracks.Keys.Where(ps => !team.ContainsKey(ps)).ToList())
            {
                if (PosAt(ps, t0) is not { } me) continue;
                var nearest = team
                    .Select(kv => (kv.Value, P: PosAt(kv.Key, t0)))
                    .Where(x => x.P is not null)
                    .OrderBy(x => Math.Pow(x.P!.Value.X - me.X, 2) + Math.Pow(x.P!.Value.Y - me.Y, 2))
                    .Select(x => x.Value)
                    .FirstOrDefault();
                if (nearest is not null) team[ps] = nearest;
            }
        }

        foreach (var ps in _tracks.Keys)
            _players[ps].Team = team.GetValueOrDefault(ps, "?");
    }
}
