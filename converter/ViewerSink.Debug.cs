using System.Text.Json.Nodes;
using Replay.Models.Events;

namespace VrfConvert;

internal sealed partial class ViewerSink
{
    private readonly Dictionary<uint, string> _spawnArch = new();

    public void RememberSpawn(ActorSpawned s)
    {
        _spawnArch[s.ActorNetGuid] = s.ArchetypePath ?? "";
        _spawnPath[s.ActorNetGuid] = s.ReplicationClassPath ?? "";
    }

    private string Arch(uint guid) => _spawnArch.GetValueOrDefault(guid, "?");

    // Set VRF_DEBUG=1 to print this after a conversion.
    public void DumpCharacters(TextWriter w)
    {
        foreach (var c in _chars.Values.OrderBy(c => c.Dev).ThenByDescending(c => c.Track.Count))
        {
            var first = c.Track.Count > 0 ? c.Track[0].T : -1;
            var last = c.Track.Count > 0 ? c.Track[^1].T : -1;
            w.WriteLine($"char {c.Guid,6} dev={c.Dev,-10} ps={c.PlayerState,5} samples={c.Track.Count,6} t={first:F0}..{last:F0} arch={Arch(c.Guid)}");
        }

        foreach (var e in _spikeRaw)
        {
            var refs = (e["p"] as JsonObject)?.Select(kv => $"{kv.Key}={Ref(kv.Value)}:{Arch(Ref(kv.Value))}:ps{PsOfAny(Ref(kv.Value))}") ?? [];
            w.WriteLine($"spike t={Num(e["t"]):F1} {e["fn"]} {string.Join(" ", refs)}");
        }

        foreach (var (t, killer, victim) in _killNotices.Where(k => PsOfChar(k.Victim) == 0).Take(15))
            w.WriteLine($"notice t={t:F1} killer={killer} ({Arch(killer)}) victim={victim} ({Arch(victim)})");

        foreach (var d in _damage.Where(d => d["DamageKilledTarget"]?.GetValue<bool>() == true).Take(400))
        {
            var ch = Ref(d["Character"]);
            if (PsOfChar(ch) != 0) continue;
            w.WriteLine($"fatal t={Num(d["__t"]):F1} char={ch} ({Arch(ch)}) icon={d["DamageIcon"]?["path"]}");
        }
    }
}
