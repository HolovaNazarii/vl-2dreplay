using System.Runtime.InteropServices.JavaScript;

namespace VrfConvert;

public static partial class WebConverter
{
    public static void Main() { }

    // Returns [replay data, list entry], both as text.
    [JSExport]
    public static string[] Convert(byte[] replay, string id, double recordedAtMs)
    {
        const string js = "/tmp/replay.js", meta = "/tmp/replay.meta.json";
        var recordedAt = DateTimeOffset.FromUnixTimeMilliseconds((long)recordedAtMs).UtcDateTime;
        ReplayWriter.Write(ReplayConverter.Convert(new MemoryStream(replay), id, recordedAt), js, meta);
        return [File.ReadAllText(js), File.ReadAllText(meta)];
    }
}
