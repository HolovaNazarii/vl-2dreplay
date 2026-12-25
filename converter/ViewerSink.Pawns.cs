using System.Text.Json.Nodes;

namespace VrfConvert;

internal sealed partial class ViewerSink
{
    // Moving non-player things: Skye's dog/wolves, Raze's Boomba, Clove's post-death form, etc.
    private JsonArray BuildPawns()
    {
        var result = new JsonArray();
        foreach (var c in _chars.Values.Where(c => c.Track.Count > 1 && !IsMainCharacter(c)).OrderBy(c => c.Track[0].T))
        {
            var arch = _spawnArch.GetValueOrDefault(c.Guid, "");
            var name = CleanName(arch);
            var owner = c.PlayerState;
            var dev = c.Dev.Split('_')[0];
            if (_abilities.TryGetValue(c.Guid, out var ab))
            {
                if (owner == 0) owner = PsOfChar(ab.OwnerChar);
                if (dev == "") dev = ab.Dev;
            }

            // Turrets and cameras only send samples while they turn: keep them from placement until removal.
            var end = c.Closed ?? c.Track[^1].T;
            var track = new JsonArray();
            if (ab is not null)
            {
                end = ab.End ?? end;
                if (ab.T < c.Track[0].T) foreach (var v in new[] { R(ab.T), (int)ab.X, (int)ab.Y, MathF.Round(ab.Yaw ?? 0) }) track.Add(v);
            }
            foreach (var s in c.Track)
            {
                track.Add(R(s.T));
                track.Add((int)s.X);
                track.Add((int)s.Y);
                track.Add((int)s.Yaw);
            }
            result.Add(new JsonObject { ["dev"] = dev, ["name"] = name, ["owner"] = owner, ["slot"] = SlotOf(_spawnPath.GetValueOrDefault(c.Guid)), ["end"] = R(end), ["track"] = track });
        }
        return result;
    }

    private bool IsMovingPawn(uint guid) =>
        _chars.TryGetValue(guid, out var c) && c.Track.Count > 1 && !IsMainCharacter(c);
}
