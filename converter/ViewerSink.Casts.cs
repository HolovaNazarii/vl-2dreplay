using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Replay.Models.Events;

namespace VrfConvert;

// Ability usage: who cast what and when, plus flight paths of grenades, flashes, arrows etc.
internal sealed partial class ViewerSink
{
    [GeneratedRegex(@"/S0/Ability_([4QEX])/")] private static partial Regex SlotFolder();

    private readonly Dictionary<uint, AbilityActor> _abilityActors = new();
    private readonly Dictionary<uint, ProjectileObj> _projectiles = new();
    private readonly Dictionary<uint, string> _spawnPath = new();
    private readonly Dictionary<(string Dev, string Slot), uint> _lastActive = new();
    private readonly List<(float T, uint Ability)> _castsRaw = new();

    // Abilities without a charge counter (ultimates, Reyna's Dismiss): entering one of these states means "used".
    private static readonly Dictionary<string, string[]> CastStates = new()
    {
        ["Ability_Vampire_E_Escape"] = ["InvulnOnlyBuff", "InvisAndInvulnBuff"],
        ["Ability_Vampire_X_Frenzy"] = ["TimedState_CastDelay"],
        ["Ability_Wushu_X_Dagger_Production"] = ["WaitForClickState"],
        ["Ability_Grenadier_X_OverloadPulse"] = ["TimedDelayState_Cast"],
        ["Ability_Guide_X_Pack"] = ["EQSState"],
        ["Ability_Gumshoe_X_InterrogateV2"] = ["TimedState_Telegraph"],
        ["Ability_Hunter_X_LaserMulti"] = ["LaserActiveTimedState"],
        ["Ability_Phoenix_X_SelfRes_Production"] = ["PreventDeathState"],
        ["Ability_Smonk_X_ReactiveRes_Engineering"] = ["ResurrectCeremonyState"],
        ["Ability_Stealth_X_Cloak_Equip"] = ["CloakState_CloakBuff"],
        ["Ability_Terra_X_DelayedBeam"] = ["CastDelayState"],
        ["Ability_Thorne_X_Resurrect_Production"] = ["EQSState"],
        ["Ability_Wraith_X_GlobalTeleport"] = ["DisappearAndEQS"],
        ["Ability_Deadeye_X_Giantslayer_Prototype_DanPrototype"] = ["State_Summoned"],
        ["Ability_Sprinter_X_LightningGun_Production"] = ["State_Summoned"],
        ["Ability_Pine_X_SelfBuffVers_Engineering"] = ["UltActiveState"],
        ["Ability_Aggrobot_X_RollyExplosion"] = ["DeployDelay"],
    };

    private static string SlotOf(string? path)
    {
        if (path is null) return "";
        if (path.Contains("_X_Markers")) return "";           // Astra's stars live in the ultimate's folder
        var m = SlotFolder().Match(path);
        if (m.Success) return m.Groups[1].Value;
        // Brimstone's folders are named after the ability instead.
        if (path.Contains("/Ability_SpeedStim/")) return "4";
        if (path.Contains("/Ability_Molotov/")) return "Q";
        if (path.Contains("/Ability_MapTargetSmoke/")) return "E";
        return path.Contains("/Ability_OrbitalStrike/") ? "X" : "";
    }

    private static string CleanName(string arch)
    {
        var name = arch.StartsWith("Default__") ? arch[9..] : arch;
        return name.EndsWith("_C") ? name[..^2] : name;
    }

    private void OnAbilitySpawn(ActorSpawned s, string dev, string name)
    {
        var slot = SlotOf(s.ReplicationClassPath);
        if (name.StartsWith("Ability_"))
            _abilityActors[s.ActorNetGuid] = new AbilityActor { Dev = dev, Name = name, Slot = slot, ChargeLog = { (s.TimeSeconds, 0) } };
        else if (name.StartsWith("Projectile_") && !name.Contains("Cosmetic"))
            _projectiles[s.ActorNetGuid] = new ProjectileObj { Dev = dev, Name = name, Slot = slot };
    }

    private void OnAbilityExport(ExportGroupReceived g, string path)
    {
        if (_projectiles.TryGetValue(g.ActorNetGuid, out var pr))
        {
            if (!g.IsActor || pr.End is not null) return;
            var payload = Serialize(w => _json.WriteExportGroup(w, g))["payload"];
            if (pr.OwnerChar == 0)
            {
                pr.OwnerChar = Ref(payload?["Instigator"]);
                // The parser cannot decode some ability actors; their projectile still names both.
                if (_abilityActors.TryGetValue(Ref(payload?["Owner"]), out var source) && source.OwnerChar == 0)
                    source.OwnerChar = pr.OwnerChar;
            }
            // Replicated movement is in metres, everything else in centimetres.
            if (payload?["ReplicatedMovement"]?["location"] is { } loc)
                pr.Track.Add(new Sample(g.TimeSeconds, Num(loc["x"]) * 100, Num(loc["y"]) * 100, 0));
            return;
        }

        if (!_abilityActors.TryGetValue(g.ActorNetGuid, out var ab)) return;
        if (g.IsActor)
        {
            if (ab.OwnerChar != 0) return;
            var payload = Serialize(w => _json.WriteExportGroup(w, g))["payload"];
            ab.OwnerChar = Ref(payload?["CreatedByCharacter"]);
            if (ab.OwnerChar == 0) ab.OwnerChar = Ref(payload?["Instigator"]);
        }
        else if (path.EndsWith(".EquipmentChargeComponent") || path.EndsWith(".SignatureAbilityResourceComponent"))
        {
            var payload = Serialize(w => _json.WriteExportGroup(w, g))["payload"];
            if (payload?["AuthResourceAmount"] is not { } node) return;
            var amount = (int)Num(node);
            // A drop together with ChargesBoughtThisRound is a refund in the shop, not a cast.
            if (payload["ChargesBoughtThisRound"] is null)
                for (var i = amount; i < ab.Charges; i++) _castsRaw.Add((g.TimeSeconds, g.ActorNetGuid));
            ab.Charges = amount;
            ab.ChargeLog.Add((g.TimeSeconds, amount));
        }
        else if (path.EndsWith(".EquippableStateMachineComponent"))
        {
            var state = Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["CurrentState"]?["path"]?.GetValue<string>();
            if (state is null or "InactiveState") return;
            _lastActive[(ab.Dev, ab.Slot)] = g.ActorNetGuid;
            if (CastStates.TryGetValue(ab.Name, out var states) && states.Contains(state))
                _castsRaw.Add((g.TimeSeconds, g.ActorNetGuid));
        }
    }

    private uint OwnerOf(AbilityActor ab)
    {
        if (PsOfChar(ab.OwnerChar) is var ps && ps != 0) return ps;
        var same = PlayersOf(ab.Dev);
        return same.Count == 1 ? same[0] : 0;
    }

    // Some objects do not replicate their instigator: use whoever last used that ability, then the nearest such agent.
    private uint OwnerOf(AbilityObj ab)
    {
        if (PsOfChar(ab.OwnerChar) is var ps && ps != 0) return ps;
        if (_abilityActors.TryGetValue(ab.UsedAbility, out var used) && OwnerOf(used) is var user && user != 0) return user;
        return PlayersOf(ab.Dev).OrderBy(p => PosAt(p, ab.T) is { } s
            ? (s.X - ab.X) * (s.X - ab.X) + (s.Y - ab.Y) * (s.Y - ab.Y) : float.MaxValue).FirstOrDefault();
    }

    private List<uint> PlayersOf(string dev) =>
        _players.Values.Where(p => p.Dev == dev && _tracks.ContainsKey(p.Guid)).Select(p => p.Guid).ToList();

    // A dead Clove loses unused smokes when the post-death window closes; that is not a cast.
    private bool IsLostCharge(AbilityActor ab, uint ps, float t) =>
        ab.Name.StartsWith("Ability_Smonk_E_") && !_abilities.Values.Any(a =>
            a.Name.StartsWith("GameObject_Smonk_NewSmoke") && MathF.Abs(a.T - t) < 2.5f && PsOfChar(a.OwnerChar) == ps);

    // [t, player, slot, name]
    private JsonArray BuildCasts()
    {
        var casts = new List<(float T, uint Ps, string Slot, string Name)>();
        var ults = new HashSet<(uint, int)>();   // an ultimate counts once per player and round

        foreach (var (t, guid) in _castsRaw)
        {
            var ab = _abilityActors[guid];
            var ps = OwnerOf(ab);
            if (ps == 0 || ab.Slot == "" || IsLostCharge(ab, ps, t)) continue;
            if (ab.Slot == "X" && !ults.Add((ps, RoundOf(t)))) continue;
            casts.Add((t, ps, ab.Slot, ab.Name));
        }

        // Remaining ultimates (and Vyse's Shear) are recognised by the object they create.
        foreach (var ab in _abilities.Values.OrderBy(a => a.T))
        {
            if (ab.Slot != "X" && ab.Name != "GameObject_Nox_WallTrap" || ab.Name.Contains("ForceProxy")) continue;
            AddFromObject(ab.T, OwnerOf(ab), ab.Slot, ab.Name);
        }
        foreach (var pr in _projectiles.Values.Where(p => p.Slot == "X" && p.Track.Count > 0))
            AddFromObject(pr.Track[0].T, PsOfChar(pr.OwnerChar), pr.Slot, pr.Name);

        // Reyna's Devour and Dismiss share one pool of charges, so a Dismiss also looks like a Devour.
        casts.RemoveAll(c => c.Name == "Ability_Vampire_Q_Heal" &&
            casts.Any(e => e.Ps == c.Ps && e.Name == "Ability_Vampire_E_Escape" && MathF.Abs(e.T - c.T) < 0.4f));

        return new JsonArray(casts.OrderBy(c => c.T)
            .Select(c => (JsonNode)new JsonArray(R(c.T), c.Ps, c.Slot, c.Name)).ToArray());

        void AddFromObject(float t, uint ps, string slot, string name)
        {
            if (ps == 0 || slot == "X" && !ults.Add((ps, RoundOf(t)))) return;
            casts.Add((t, ps, slot, name));
        }
    }

    private JsonArray BuildProjectiles()
    {
        var result = new JsonArray();
        foreach (var pr in _projectiles.Values.Where(p => p.Track.Count > 0).OrderBy(p => p.Track[0].T))
        {
            var track = new JsonArray();
            foreach (var s in pr.Track)
            {
                track.Add(R(s.T));
                track.Add((int)s.X);
                track.Add((int)s.Y);
            }
            result.Add(new JsonObject
            {
                ["dev"] = pr.Dev, ["name"] = pr.Name, ["slot"] = pr.Slot, ["owner"] = PsOfChar(pr.OwnerChar),
                ["end"] = R(pr.End ?? pr.Track[^1].T), ["track"] = track,
            });
        }
        return result;
    }
}
