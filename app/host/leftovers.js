// Ends what a closed PTY leaves running on Windows. node-pty lists the programs in the terminal once and ends
// those, so one that was being started at that moment is missed: a shell, or the agent in it, then runs on unseen.

const { execFile } = require('child_process');

// Every program in a PTY inherits its id in AGENTTERM_SESSION. That alone is not enough to end one: an editor that
// was opened from the terminal has it too. A leftover is also still attached to a console of this host, or was
// created suspended by a program that ended before it could start it.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
public static class Leftovers {
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr read);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int what, byte[] buffer, int size, IntPtr length);

  const int QUERY_AND_READ = 0x0410, BASIC = 0, CONSOLE_HOST = 49;

  static byte[] Query(IntPtr process, int what, int size) {
    var buffer = new byte[size];
    return NtQueryInformationProcess(process, what, buffer, size, IntPtr.Zero) == 0 ? buffer : new byte[size];
  }
  static byte[] Read(IntPtr process, long address, long size) {
    var buffer = new byte[size];
    IntPtr read;
    return ReadProcessMemory(process, (IntPtr)address, buffer, (IntPtr)size, out read) ? buffer : new byte[size];
  }
  static long Pointer(IntPtr process, long address) { return BitConverter.ToInt64(Read(process, address, 8), 0); }

  static string SessionOf(IntPtr process) {
    long parameters = Pointer(process, BitConverter.ToInt64(Query(process, BASIC, 48), 8) + 0x20);
    long size = Math.Min(Pointer(process, parameters + 0x3F0), 1 << 20);
    if (size <= 0) return null;
    var all = Encoding.Unicode.GetString(Read(process, Pointer(process, parameters + 0x80), size)).Split((char)0);
    var found = all.FirstOrDefault(v => v.StartsWith("AGENTTERM_SESSION=", StringComparison.Ordinal));
    return found == null ? null : found.Substring(18);
  }
  static int ConsoleOf(IntPtr process) { return (int)(BitConverter.ToInt64(Query(process, CONSOLE_HOST, 8), 0) & ~3L); }
  static int ParentOf(IntPtr process) { return (int)BitConverter.ToInt64(Query(process, BASIC, 48), 40); }
  static int ParentOf(int pid) {
    var process = OpenProcess(QUERY_AND_READ, false, pid);
    try { return ParentOf(process); } finally { CloseHandle(process); }
  }
  static bool IsConsole(int pid, Dictionary<int, string> running) {
    string name;
    return running.TryGetValue(pid, out name) && (name == "conhost" || name == "OpenConsole");
  }
  static bool IsSuspended(Process process) {
    return process.Threads.Cast<ProcessThread>().All(t => t.ThreadState == System.Diagnostics.ThreadState.Wait && t.WaitReason == ThreadWaitReason.Suspended);
  }

  public static void End(int host, string[] sessions) {
    var processes = Process.GetProcesses();
    var running = processes.ToDictionary(p => p.Id, p => p.ProcessName);
    foreach (var process in processes) {
      var handle = OpenProcess(QUERY_AND_READ, false, process.Id);
      if (handle == IntPtr.Zero) continue;
      try {
        if (!sessions.Contains(SessionOf(handle))) continue;
        // For a console Windows gives its program here, and for a program that never started the one that created it.
        int console = ConsoleOf(handle);
        bool isAttached = !IsConsole(process.Id, running) && IsConsole(console, running) && ParentOf(console) == host;
        bool neverStarted = !running.ContainsKey(ParentOf(handle)) && IsSuspended(process);
        if (!isAttached && !neverStarted) continue;
        process.Kill();
        Console.WriteLine(process.Id + " " + process.ProcessName);
      }
      catch (InvalidOperationException) { } // it ended by itself
      catch (System.ComponentModel.Win32Exception e) { Console.Error.WriteLine(process.Id + " " + e.Message); }
      finally { CloseHandle(handle); }
    }
  }
}
'@
[Leftovers]::End($env:AGENTTERM_LEFTOVERS_HOST, $env:AGENTTERM_LEFTOVERS_SESSIONS.Split(' '))
`;

// Ends what is left of these PTYs of the host with process id `host`. Resolves to a line for each program ended.
function endLeftovers(host, ids) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const env = { ...process.env, AGENTTERM_LEFTOVERS_HOST: String(host), AGENTTERM_LEFTOVERS_SESSIONS: ids.join(' ') };
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { env, windowsHide: true, timeout: 20000 },
      (err, stdout) => (err ? reject(err) : resolve(stdout.split(/\r?\n/).filter(Boolean))));
  });
}

module.exports = { endLeftovers };
