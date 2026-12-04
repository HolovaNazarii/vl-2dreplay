using System.Text.Json.Nodes;

namespace VrfConvert;

internal sealed partial class ViewerSink
{
    private JsonArray BuildKills()
    {
        var fatal = _damage
            .Where(d => d["DamageKilledTarget"]?.GetValue<bool>() == true)
            .Select(d => (T: Num(d["__t"]), Victim: Ref(d["Character"]), D: d, Used: false))
            .ToList();

        var kills = new List<(float T, uint Killer, uint Victim, JsonNode? D)>();
        foreach (var (t, killerChar, victimChar) in _killNotices.OrderBy(k => k.T))
        {
            if (kills.Any(k => k.Victim == PsOfChar(victimChar) && Math.Abs(k.T - t) < 2f)) continue;
            JsonNode? dmg = null;
            for (var i = 0; i < fatal.Count; i++)
            {
                if (fatal[i].Used || fatal[i].Victim != victimChar || Math.Abs(fatal[i].T - t) > 2f) continue;
                dmg = fatal[i].D;
                fatal[i] = fatal[i] with { Used = true };
                break;
            }
            if (!IsPlayerBody(victimChar)) continue; // destroyed utility (Boomba, Skye's dog, camera, turret...)
            kills.Add((t, PsOfChar(killerChar), PsOfChar(victimChar), dmg));
        }

        // Deaths without a kill notice (spike, falling, some abilities).
        foreach (var f in fatal.Where(f => !f.Used))
        {
            if (!IsPlayerBody(f.Victim)) continue;
            var victim = PsOfChar(f.Victim);
            if (kills.Any(k => k.Victim == victim && Math.Abs(k.T - f.T) < 2f)) continue;
            kills.Add((f.T, Ref(f.D["DamagerPlayerState"]), victim, f.D));
        }

        var result = new JsonArray();
        foreach (var k in kills.OrderBy(k => k.T))
        {
            var kp = PosAt(k.Killer, k.T);
            var vp = PosAt(k.Victim, k.T);
            var o = new JsonObject
            {
                ["t"] = R(k.T),
                ["k"] = k.Killer,
                ["v"] = k.Victim,
                ["w"] = WeaponName(k.D),
                ["hs"] = k.D?["DamagedBone"]?.GetValue<string>() == "Head",
                ["r"] = RoundOf(k.T),
            };
            if (kp is { } a) { o["kx"] = (int)a.X; o["ky"] = (int)a.Y; }
            if (vp is { } b) { o["vx"] = (int)b.X; o["vy"] = (int)b.Y; }
            result.Add(o);
        }
        return result;
    }

    private string WeaponName(JsonNode? d)
    {
        if (d is null) return "";
        var eq = Ref(d["EquippableUsed"]);
        if (eq != 0 && _equipNames.TryGetValue(eq, out var name)) return name;
        foreach (var key in new[] { "DamageIcon", "DamageCauser", "DamageType" })
        {
            var path = d[key]?["path"]?.GetValue<string>();
            if (string.IsNullOrEmpty(path)) continue;
            var leaf = path[(path.LastIndexOf('/') + 1)..];
            var dot = leaf.IndexOf('.');
            if (dot > 0) leaf = leaf[..dot];
            return leaf.Replace("DmgType_", "");
        }
        return "";
    }

    private JsonArray BuildSpike()
    {
        var result = new JsonArray();
        foreach (var e in _spikeRaw)
        {
            var t = Num(e["t"]);
            var fn = e["fn"]!.GetValue<string>();
            var p = e["p"];
            var (type, charKey) = fn switch
            {
                "BombPlantStartRPC" => ("plant_start", "Planter"),
                "BombPlantedRPC" => ("plant", "BombPlanter"),
                "BombPlantCancelRPC" => ("plant_cancel", ""),
                "BombDefuseStartRPC" => ("defuse_start", "Defuser"),
                "BombDefuseStopRPC" => ("defuse_stop", ""),
                "BombDefusedRPC" => ("defuse", "DefusingCharacter"),
                "BombExplodedRPC" => ("explode", ""),
                _ => (fn, ""),
            };
            var ps = charKey == "" ? 0 : PsOfAny(Ref(p?[charKey]));
            var o = new JsonObject { ["t"] = R(t), ["type"] = type, ["p"] = ps, ["r"] = RoundOf(t) };
            if (p?["PlantLocation"] is { } loc)
            {
                o["x"] = (int)Num(loc["x"]);
                o["y"] = (int)Num(loc["y"]);
            }
            else if (ps != 0 && PosAt(ps, t) is { } pos)
            {
                o["x"] = (int)pos.X;
                o["y"] = (int)pos.Y;
            }
            if (p?["PlantSite"] is { } site) o["site"] = site.GetValue<int>();
            result.Add(o);
        }
        return result;
    }
}
