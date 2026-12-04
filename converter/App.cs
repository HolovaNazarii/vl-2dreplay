using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace VrfConvert;

// Started by a double click: unpacks the viewer, opens it and converts new replays in the background.
// The page picks up finished replays by itself. Everything lives in %LOCALAPPDATA%\VrfViewer.
internal static partial class App
{
    private const string Title = "VRF Viewer";
    private const uint YesNoQuestion = 0x24, ErrorIcon = 0x10;
    private const int Yes = 6;

    public static int Run()
    {
        try
        {
            var home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VrfViewer");
            var data = Path.Combine(home, "data");
            Directory.CreateDirectory(data);

            using var mutex = new Mutex(true, "VrfViewer.Converting", out var first);
            if (!first)   // still converting from the previous start
            {
                OpenViewer(home);
                return 0;
            }

            Unpack(Path.Combine(home, "viewer"));
            var lookUpNames = AskAboutNames(Path.Combine(home, "nicknames.txt"));
            var pending = Program.Pending(Program.DemosFolder, data, false);
            IndexWriter.Write(data, pending.Count);
            OpenViewer(home);
            return Program.Convert(pending, data, lookUpNames, false);
        }
        catch (Exception ex)
        {
            MessageBoxW(0, ex.Message, Title, ErrorIcon);
            return 1;
        }
    }

    private static void Unpack(string folder)
    {
        Directory.CreateDirectory(folder);
        var assembly = Assembly.GetExecutingAssembly();
        const string prefix = "viewer/";
        foreach (var name in assembly.GetManifestResourceNames().Where(n => n.StartsWith(prefix)))
        {
            using var source = assembly.GetManifestResourceStream(name)!;
            using var target = File.Create(Path.Combine(folder, name[prefix.Length..]));
            source.CopyTo(target);
        }
    }

    // Asked once; delete the file to be asked again.
    private static bool AskAboutNames(string file)
    {
        if (!File.Exists(file))
        {
            var languages = Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\International\User Profile", "Languages", null) as string[] ?? [];
            var ukrainian = languages.Any(l => l.StartsWith("uk", StringComparison.OrdinalIgnoreCase));
            var answer = MessageBoxW(0, ukrainian
                ? "Показувати ніки гравців?\n\nУ реплеях є лише ID акаунтів. Програма може запитати ніки у Riot Client на цьому комп'ютері " +
                "(він має бути відкритий, і ти маєш у нього увійти). Це неофіційна функція Riot Client.\n\nБез цього будуть імена агентів."
                : "Show player names?\n\nReplays only contain account IDs. The program can ask the Riot Client on this computer for the names " +
                "(it must be open and you must be signed in). This is an unofficial Riot Client feature.\n\nOtherwise agent names are shown.",
                Title, YesNoQuestion);
            File.WriteAllText(file, answer == Yes ? "yes" : "no");
        }
        return File.ReadAllText(file).Trim() == "yes";
    }

    // Edge in app mode looks like a normal program window; otherwise the default browser.
    private static void OpenViewer(string home)
    {
        var page = Path.Combine(home, "viewer", "index.html");
        var edge = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe", "", null) as string;
        if (File.Exists(edge))
            Process.Start(edge, [$"--app={new Uri(page).AbsoluteUri}", "--start-maximized"]);
        else
            Process.Start(new ProcessStartInfo(page) { UseShellExecute = true });
    }

    [LibraryImport("user32.dll", StringMarshalling = StringMarshalling.Utf16)]
    private static partial int MessageBoxW(nint owner, string text, string caption, uint type);

    // The exe has no console of its own; with arguments it writes to the one it was started from.
    [LibraryImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static partial bool AttachConsole(int processId);
}
