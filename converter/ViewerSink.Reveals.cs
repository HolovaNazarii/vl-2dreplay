using System.Text.Json.Nodes;
using Replay.Models.Events;

namespace VrfConvert;

// Who was really revealed or suppressed: the game plays an effect on every player an ability has found.
// The effect also names the character who caused it (`FXC.EffectContext`; Sova's drone is not resolved to its player: by = 0).
internal sealed partial class ViewerSink
{
    // Effect on the victim, folder slot of the ability, kind. One-shot effects have no end: a reveal then lasts RevealSeconds.
    private static readonly Dictionary<string, (string Dev, string Slot, string Kind)> RevealEffects = new()
    {
        ["FXC_Hunter_Q_RevealTarget"] = ("Hunter", "Q", "reveal"),                      // Sova, Recon Bolt
        ["FXC_Hunter_E_RevealTarget_Aimed"] = ("Hunter", "E", "reveal"),                // Owl Drone's dart
        ["FXC_Hunter_X_Buff_RevealTarget"] = ("Hunter", "X", "reveal"),                 // hit by Hunter's Fury
        ["FXC_BountyHunter_E_LoSReveal"] = ("BountyHunter", "E", "reveal"),             // Fade, Haunt
        ["FXC_Gumshoe_X_RevealLocation_Prototype_Reping"] = ("Gumshoe", "X", "reveal"), // Cypher, Neural Theft
        ["FXC_Gumshoe_E_RevealLocation"] = ("Gumshoe", "E", "reveal"),                  // Spycam's dart
        ["FXC_Gumshoe_4_ConcussReveal"] = ("Gumshoe", "4", "reveal"),                   // Trapwire
        ["FXC_Cashew_4_StealthSoftReveal"] = ("Cashew", "4", "reveal"),                 // Tejo, Stealth Drone
        ["FXC_Cashew_Q_MultiRevealLocation"] = ("Cashew", "Q", "reveal"),               // Special Delivery
        ["FXC_Grenadier_Player_Suppressed"] = ("Grenadier", "", "suppress"),            // KAY/O (knife or ultimate), also Iso's Undercut
        ["FXC_Cashew_4_Suppressed"] = ("Cashew", "4", "suppress"),
    };
    private const float RevealSeconds = 1;

    private readonly List<RevealObj> _reveals = new();

    private sealed class RevealObj
    {
        public float T;
        public float? End;
        public uint Char, By;
        public long Effect;
        public (string Dev, string Slot, string Kind) What;
    }

    private void OnRevealRpc(RpcReceived r)
    {
        if (r.FunctionName is "MulticastPlayContinuousEffect" or "MulticastPlayOneShotEffect")
        {
            var p = Payload(r);
            if (p?["EffectContainer"]?["path"]?.GetValue<string>() is not { } path) return;
            var name = path[(path.LastIndexOf('.') + 1)..];
            if (name.EndsWith("_C")) name = name[..^2];
            if (!RevealEffects.TryGetValue(name, out var what)) return;
            _reveals.Add(new RevealObj
            {
                T = r.TimeSeconds, Char = r.ActorNetGuid, Effect = (long)Num(p["EffectId"]), What = what,
                By = Ref((p["FunctionObjectValues"] as JsonArray)?.FirstOrDefault(v => v?["Name"]?["TagName"]?.GetValue<string>() == "FXC.EffectContext")?["Value"]),
                End = r.FunctionName == "MulticastPlayOneShotEffect" ? r.TimeSeconds + RevealSeconds : null,
            });
        }
        else if (r.FunctionName == "MulticastStopContinuousEffect" && _reveals.Exists(x => x.Char == r.ActorNetGuid && x.End is null))
        {
            var id = (long)Num(Payload(r)?["EffectId"]);
            if (_reveals.FindLast(x => x.Char == r.ActorNetGuid && x.End is null && x.Effect == id) is { } reveal) reveal.End = r.TimeSeconds;
        }
    }

    // [start, end, player, kind, dev of the agent who did it, folder slot ("" = unknown), player who did it (0 = unknown)]
    private JsonArray BuildReveals()
    {
        var rows = new JsonArray();
        var last = new Dictionary<(uint, string), float>();
        foreach (var x in _reveals.OrderBy(x => x.T))
        {
            if (!IsPlayerBody(x.Char)) continue;
            var ps = PsOfChar(x.Char);
            var by = x.By == 0 ? 0 : PsOfChar(x.By);
            var (dev, slot, kind) = x.What;
            if (dev == "Grenadier" && _chars.Values.Any(c => c.PlayerState == by && by != 0 && c.Dev == "Sequoia")) (dev, slot) = ("Sequoia", "Q");
            var key = (ps, x.What.Dev + x.What.Slot + x.What.Kind);
            if (last.TryGetValue(key, out var before) && x.T - before < 0.05f) continue;   // the same effect sent twice
            last[key] = x.T;
            rows.Add(new JsonArray(R(x.T), R(x.End ?? x.T + RevealSeconds), ps, kind, dev, slot, by));
        }
        return rows;
    }
}
