using Replay.Encoding.Archives;
using Replay.Valorant;
using Replay.Valorant.Events;

namespace VrfConvert;

internal static class ReplayConverter
{
    public static ConvertedReplay Convert(string path)
    {
        using var file = File.OpenRead(path);
        return Convert(file, Path.GetFileNameWithoutExtension(path), File.GetLastWriteTimeUtc(path));
    }

    public static ConvertedReplay Convert(Stream file, string id, DateTime recordedAt)
    {
        var sink = new ViewerSink();
        using var archive = new FBinaryArchive(file);
        var enricher = new ValorantEventEnricher(sink);
        var result = ValorantReplayReader.CreateDefault(null, enricher).Read(archive);
        enricher.Complete();
        if (Environment.GetEnvironmentVariable("VRF_DEBUG") == "1") sink.DumpCharacters(Console.Out);

        var levels = result.Metadata.ReplayHeader.LevelNamesAndTimes;
        var mapPath = levels.Length > 0 ? levels[0].LevelName : "";
        return sink.Build(id, mapPath, result.Metadata.ReplayVersion.Branch ?? "", recordedAt);
    }
}
