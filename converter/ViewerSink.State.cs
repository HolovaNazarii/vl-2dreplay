using System.Text.Json.Nodes;
using Replay.Models.Events;
using Replay.Valorant.Events.Flashes;
using Replay.Valorant.Events.Nearsights;

namespace VrfConvert;

// Per-player state over time for the side panels (health, armour, credits, gun, ability charges, ultimate points)
// and who was blinded when.
internal sealed partial class ViewerSink
{
    // Key is resolved to a player only when building: either a character or a player state net guid.
    private readonly List<(float T, uint Who, string Key, int Value)> _state = new();
    private readonly List<(float T, uint Char, uint Gun)> _equips = new();
    private readonly List<BlindObj> _blinds = new();

    private void OnStateExport(ExportGroupReceived g, string path)
    {
        if (path == "/Script/ShooterGame.AresInventory")
        {
            var gun = Ref(Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["NewCurrentEquippable"]);
            if (gun != 0) _equips.Add((g.TimeSeconds, g.ActorNetGuid, gun));
        }
        else if (path == "/Script/ShooterGame.MoneyManagementComponent")
        {
            if (Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["Money"] is { } money)
                _state.Add((g.TimeSeconds, g.ActorNetGuid, "money", (int)Num(money)));
        }
        else if (g.IsActor && path.StartsWith("/Game/Gear/") && path.EndsWith("ArmorItem_C"))
        {
            var owner = Ref(Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["Owner"]);
            if (owner != 0) _state.Add((g.TimeSeconds, owner, "armor", path.Contains("Heavy") ? 50 : 25));
        }
    }

    // Damage, healing and round resets all report the resulting value of every section they touched.
    private void OnLifeChanges(uint character, float t, JsonNode? payload)
    {
        foreach (var change in (payload?["LifeChangeEvents"] ?? payload?["LifeChanges"])?.AsArray() ?? [])
        {
            var key = change?["ChangedComponent"]?["path"]?.GetValue<string>() switch
            {
                "HealthDamageSection" => "hp",
                "AttachedDamageSection" => "armor",
                _ => null,
            };
            if (key is not null && change!["LifeResult"] is { } life)
                _state.Add((t, character, key, (int)MathF.Ceiling(Num(life))));
        }
    }

    private void OnFlashHit(ValorantFlashPlayerHit hit)
    {
        if (hit.InitialDurationSeconds is not { } duration) return;
        _blinds.Add(new BlindObj
        {
            T = hit.TimeSeconds, End = hit.TimeSeconds + duration, Kind = "flash",
            Player = hit.TargetPlayerStateNetGuid ?? 0, Char = hit.TargetCharacterNetGuid,
        });
    }

    private void OnNearsightHit(ValorantNearsightPlayerHit hit) => _blinds.Add(new BlindObj
    {
        T = hit.TimeSeconds, End = hit.TimeSeconds + (hit.ConfiguredDurationSeconds ?? 0), Kind = "near",
        Player = hit.TargetPlayerStateNetGuid ?? 0, Char = hit.TargetCharacterNetGuid, EffectId = hit.EffectId,
    });

    private void OnNearsightEnded(ValorantNearsightPlayerEffectEnded e)
    {
        if (_blinds.FindLast(b => b.EffectId == e.EffectId && b.Char == e.TargetCharacterNetGuid) is { } blind)
            blind.End = e.TimeSeconds;
    }

    // { "<player>": { hp: [t, v, ...], armor, money, ult, gun: [t, "Rifles/AK", ...], "4": charges, ... } }, changes only.
    private JsonObject BuildState(JsonArray kills)
    {
        var series = new Dictionary<uint, Dictionary<string, List<(float T, JsonNode V)>>>();
        foreach (var (t, who, key, value) in _state)
        {
            if (key == "hp" && !IsPlayerBody(who)) continue;   // health of the player's utility, not of the player
            Add(PsOfAny(who), key, t, value);
        }
        // Armour is lost on death and when sides switch (and in every overtime round).
        foreach (var k in kills) Add(k!["v"]!.GetValue<uint>(), "armor", Num(k["t"]) + 0.02f, 0);
        foreach (var r in _rounds.Where(r => r.Index == 12 || r.Index >= 24))
            foreach (var ps in _tracks.Keys) Add(ps, "armor", r.Start - 0.5f, 0);
        foreach (var (t, ch, gun) in _equips)
        {
            var path = _spawnPath.GetValueOrDefault(gun, "");
            var m = GunFolder().Match(path);
            // Guns that are abilities (Headhunter, Tour De Force, Overdrive) are written as "@Q" / "@X".
            if (m.Success) Add(PsOfChar(ch), "gun", t, m.Groups[1].Success ? m.Groups[1].Value : "@" + SlotOf(path));
        }
        foreach (var ab in _abilityActors.Values)
        {
            if (ab.Slot == "" || ab.ChargeLog.Count == 0 || ab.Name.Contains("WorldTargeting")) continue;
            foreach (var (t, n) in ab.ChargeLog) Add(OwnerOf(ab), ab.Slot, t, n);
        }

        var result = new JsonObject();
        foreach (var (ps, keys) in series)
        {
            var player = new JsonObject();
            foreach (var (key, points) in keys)
            {
                var flat = new JsonArray();
                string? last = null;
                foreach (var (t, v) in points.OrderBy(p => p.T))
                {
                    var text = v.ToJsonString();
                    if (text == last) continue;
                    last = text;
                    flat.Add(R(t));
                    flat.Add(v);
                }
                player[key] = flat;
            }
            result[ps.ToString()] = player;
        }
        return result;

        void Add(uint ps, string key, float t, JsonNode value)
        {
            if (!_tracks.ContainsKey(ps)) return;
            if (!series.TryGetValue(ps, out var keys)) series[ps] = keys = new();
            if (!keys.TryGetValue(key, out var points)) keys[key] = points = new();
            points.Add((t, value));
        }
    }

    // [start, end, player, "flash" | "near"]
    private JsonArray BuildBlinds() => new(_blinds
        .Select(b => (b, ps: b.Player != 0 ? b.Player : PsOfChar(b.Char)))
        .Where(x => x.ps != 0 && x.b.End > x.b.T)
        .OrderBy(x => x.b.T)
        .Select(x => (JsonNode)new JsonArray(R(x.b.T), R(x.b.End), x.ps, x.b.Kind)).ToArray());
}
