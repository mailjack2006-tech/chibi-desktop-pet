using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Chibi 桌寵")]
[assembly: AssemblyDescription("Chibi Live2D Desktop Pet & Control Center Launcher")]
[assembly: AssemblyProduct("Chibi 桌寵")]
[assembly: AssemblyVersion("2.2.0.0")]
[assembly: AssemblyFileVersion("2.2.0.0")]

static class Program {
    [STAThread]
    static void Main(string[] args) {
        try {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            string exePath = Path.Combine(baseDir, "runtime", "electron.exe");
            string appDir = Path.Combine(baseDir, "app");
            string entryJs = Path.Combine(appDir, "main.js");

            if (!File.Exists(exePath) || !File.Exists(entryJs)) {
                MessageBox.Show(
                    "找不到啟動檔案！\n\n如果您是直接在壓縮檔（.zip）裡面雙擊，請先按右鍵「解壓縮全部」到任意資料夾後，再雙擊 Chibi桌寵.exe 啟動。",
                    "Chibi 桌寵",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );
                return;
            }

            string extraArgs = "";
            if (args != null) {
                foreach (string a in args) {
                    if (string.Equals(a, "--settings", StringComparison.OrdinalIgnoreCase)) {
                        extraArgs = " --settings";
                        break;
                    }
                }
            }

            var psi = new ProcessStartInfo();
            psi.FileName = exePath;
            psi.Arguments = "\"" + appDir + "\"" + extraArgs;
            psi.WorkingDirectory = appDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            Process.Start(psi);
        } catch (Exception ex) {
            MessageBox.Show(
                "啟動失敗：" + ex.Message,
                "Chibi 桌寵",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
        }
    }
}
