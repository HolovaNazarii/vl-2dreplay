using System.Text.Json.Nodes;
using Replay.Models.Events;
using Replay.Valorant.Events.Combat;

namespace VrfConvert;

internal sealed partial class ViewerSink
{
    private void OnSpawn(ActorSpawned s)
    {
        RememberSpawn(s);
        var arch = s.ArchetypePath ?? "";
        var pc = PcArchetype().Match(arch);
        if (pc.Success)
        {
            var ch = Char(s.ActorNetGuid);
            ch.Dev = pc.Groups[1].Value;
            ch.Spawned = s.TimeSeconds;
            return;
        }

        var cls = AbilityClass().Match(s.ReplicationClassPath ?? "");
        if (!cls.Success) return;
        var name = CleanName(arch);
        OnAbilitySpawn(s, cls.Groups[1].Value, name);
        if (!AbilityObject().IsMatch(name)) return;

        var json = Serialize(w => _json.WriteActorSpawned(w, s));
        _abilities[s.ActorNetGuid] = new AbilityObj
        {
            Guid = s.ActorNetGuid,
            Dev = cls.Groups[1].Value,
            Name = name,
            Slot = SlotOf(s.ReplicationClassPath),
            UsedAbility = _lastActive.GetValueOrDefault((cls.Groups[1].Value, SlotOf(s.ReplicationClassPath))),
            T = s.TimeSeconds,
            X = Num(json["location"]?["x"]),
            Y = Num(json["location"]?["y"]),
            Yaw = s.Rotation is null ? null : Num(json["rotation"]?["yaw"]),
        };
    }

    private void OnClosed(ActorClosed c)
    {
        if (_chars.TryGetValue(c.ActorNetGuid, out var ch)) ch.Closed ??= c.TimeSeconds;
        if (_abilities.TryGetValue(c.ActorNetGuid, out var ab)) ab.End ??= c.TimeSeconds;
        if (_projectiles.TryGetValue(c.ActorNetGuid, out var pr)) pr.End ??= c.TimeSeconds;
    }

    private void OnExport(ExportGroupReceived g)
    {
        var path = g.ExportGroupPath ?? "";
        if (g.IsActor && path.EndsWith("_PC_C") && path.StartsWith("/Game/Characters/"))
        {
            var ch = Char(g.ActorNetGuid);
            if (ch.PlayerState != 0) return;
            var ps = Ref(Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["PlayerState"]);
            if (ps != 0) ch.PlayerState = ps;
            return;
        }

        if (path == "/Game/GameModes/Bomb/BombPlayerState.BombPlayerState_C" && g.IsActor)
        {
            var payload = Serialize(w => _json.WriteExportGroup(w, g))["payload"];
            if (payload is null) return;
            var player = Player(g.ActorNetGuid);
            if (payload["Subject"] is { } subject) player.Subject = subject.GetValue<string>();
            if (payload["NumUltimatePoints"] is { } ult) _state.Add((g.TimeSeconds, g.ActorNetGuid, "ult", (int)Num(ult)));
            if (Ref(payload["PlayerInfo"]) is var info and not 0) _infoOwner[info] = g.ActorNetGuid;
            if (payload["CompetitiveTier"] is { } tier) player.Tier = tier.GetValue<int>();
            foreach (var key in new[] { "PossessedCharacter", "SpawnedCharacter" })
            {
                var cg = Ref(payload[key]);
                if (cg != 0 && Char(cg).PlayerState == 0) Char(cg).PlayerState = g.ActorNetGuid;
            }
            return;
        }

        if (path == "/Game/GameModes/Bomb/BombGameState.BombGameState_C")
        {
            var updates = Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["RoundResults"]?["Updates"]?.AsArray();
            if (updates is null) return;
            foreach (var u in updates)
            {
                if (u?["RoundNumber"] is { } rn) _roundResults[rn.GetValue<int>()] = u.DeepClone();
            }
            return;
        }

        if (g.IsActor && _abilities.TryGetValue(g.ActorNetGuid, out var ab) && ab.OwnerChar == 0)
        {
            var inst = Ref(Serialize(w => _json.WriteExportGroup(w, g))["payload"]?["Instigator"]);
            if (inst != 0) ab.OwnerChar = inst;
        }

        OnShapeExport(g);
        OnStatsExport(g);
        OnAbilityExport(g, path);
        OnStateExport(g, path);
    }

    private void OnRpc(RpcReceived r)
    {
        var t = r.TimeSeconds;
        OnShapeRpc(r);
        OnRevealRpc(r);
        switch (r.FunctionName)
        {
            case "ClientRoundStart":
                if (CurrentRound is { End: null } open) open.End = t;
                _rounds.Add(new RoundInfo { Index = _rounds.Count, Start = t });
                return;
            case "ClientBuyPhaseEnd":
                if (CurrentRound is { } rb) rb.BuyEnd ??= t;
                return;
            case "ClientResetRound":
                if (CurrentRound is { } re) re.End ??= t;
                return;
            case "MulticastSetPhase":
                if (CurrentRound is { } rp && Payload(r)?["NewPhase"]?.GetValue<int>() == 5) rp.CombatEnd ??= t;
                return;
            case "MulticastNotifyKilledEnemy":
            {
                var p = Payload(r);
                _killNotices.Add((t, Ref(p?["KillerCharacter"]), Ref(p?["KilledCharacter"])));
                return;
            }
            case "MulticastNotifyDamage_Point":
            case "MulticastNotifyDamage_Base":
            {
                var p = Payload(r);
                if (p is null) return;
                OnLifeChanges(r.ActorNetGuid, t, p);
                p["__t"] = t;
                _damage.Add(p);
                return;
            }
            case "MulticastNotifyHeal":
            case "MulticastSectionLifeChange":
                OnLifeChanges(r.ActorNetGuid, t, Payload(r));
                return;
            case "BombPlantStartRPC":
            case "BombPlantedRPC":
            case "BombPlantCancelRPC":
            case "BombDefuseStartRPC":
            case "BombDefuseStopRPC":
            case "BombDefusedRPC":
            case "BombExplodedRPC":
            {
                var p = Payload(r) ?? new JsonObject();
                _spikeRaw.Add(new JsonObject { ["t"] = t, ["fn"] = r.FunctionName, ["p"] = p.DeepClone() });
                return;
            }
            case "BombPickedUpRPC":
                _carrierRaw.Add((t, "pickup", Ref(Payload(r)?["NewBombHolder"])));
                return;
            case "BombDroppedRPC":
                _carrierRaw.Add((t, "drop", Ref(Payload(r)?["OldBombHolder"])));
                return;
            case "MulticastReceivePlayerResurrectEvent":
            {
                var p = Payload(r);
                _revives.Add((t, Ref(p?["ResurrectedPlayer"]), Ref(p?["ResurrectorPlayer"])));
                return;
            }
        }
    }

    private JsonNode? Payload(RpcReceived r) => Serialize(w => _json.WriteRpc(w, r))["payload"];

    private void OnShot(ValorantShotReceived shot)
    {
        var s = Serialize(w => _json.WriteValorantShot(w, shot))["shot"];
        if (s is null) return;
        if (s["equippable"] is JsonObject eq && eq["name"] is { } name)
            _equipNames[Ref(eq)] = name.GetValue<string>();
        s["__t"] = shot.TimeSeconds;
        _shotsRaw.Add(s);
    }
}
