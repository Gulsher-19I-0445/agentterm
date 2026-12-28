# Runs the command line in AGENTTERM_HIDDEN_COMMAND on a new desktop that is not on the screen, and exits with its
# exit code. Started by hidden.js. Node cannot choose the desktop of a process, so this calls Windows directly.
param([switch]$EndLeftovers)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class HiddenDesktop {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct StartupInfo {
    public int Size; public string Reserved, Desktop, Title;
    public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
    public short Show, Reserved2Size; public IntPtr Reserved2, Input, Output, Error;
  }
  [StructLayout(LayoutKind.Sequential)]
  struct ProcessInfo { public IntPtr Process, Thread; public int ProcessId, ThreadId; }
  [StructLayout(LayoutKind.Sequential)]
  struct JobLimits {
    public long ProcessTime, JobTime; public int Flags; public UIntPtr MinSet, MaxSet; public int Processes;
    public UIntPtr Affinity; public int Priority, Scheduling;
    public ulong Reads, Writes, Others, ReadBytes, WriteBytes, OtherBytes;
    public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }

  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CreateProcessW(string file, StringBuilder command, IntPtr process, IntPtr thread, bool inherit, uint flags, IntPtr env, string cwd, ref StartupInfo startup, out ProcessInfo info);
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateJobObjectW(IntPtr security, IntPtr name);
  [DllImport("kernel32", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, int size);
  [DllImport("kernel32", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32", SetLastError = true)] static extern bool TerminateProcess(IntPtr process, int exitCode);
  [DllImport("kernel32", SetLastError = true)] static extern uint ResumeThread(IntPtr thread);
  [DllImport("kernel32", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
  [DllImport("kernel32", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr process, out int exitCode);
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int which);

  const uint AllAccess = 0x10000000, Suspended = 0x4, Forever = 0xFFFFFFFF;
  const int UseStdHandles = 0x100, EndWithJob = 0x2000, ExtendedLimits = 9;

  static void Check(bool ok) { if (!ok) throw new Win32Exception(); }

  // The job and the desktop are left for Windows to close when this process ends, also when it is killed.
  // That is what ends the leftovers. The desktop itself lasts as long as a program uses it.
  public static int Run(string command, bool endLeftovers) {
    var startup = new StartupInfo { Desktop = "agentterm-" + Guid.NewGuid().ToString("N"), Flags = UseStdHandles, Input = GetStdHandle(-10), Output = GetStdHandle(-11), Error = GetStdHandle(-12) };
    startup.Size = Marshal.SizeOf(startup);
    Check(CreateDesktopW(startup.Desktop, IntPtr.Zero, IntPtr.Zero, 0, AllAccess, IntPtr.Zero) != IntPtr.Zero);
    ProcessInfo info;
    Check(CreateProcessW(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, Suspended, IntPtr.Zero, null, ref startup, out info));
    try { if (endLeftovers) EndWithThisProcess(info.Process); }
    catch { TerminateProcess(info.Process, 1); throw; }
    ResumeThread(info.Thread);
    WaitForSingleObject(info.Process, Forever);
    int exitCode;
    Check(GetExitCodeProcess(info.Process, out exitCode));
    return exitCode;
  }

  static void EndWithThisProcess(IntPtr process) {
    IntPtr job = CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
    Check(job != IntPtr.Zero);
    var limits = new JobLimits { Flags = EndWithJob };
    Check(SetInformationJobObject(job, ExtendedLimits, ref limits, Marshal.SizeOf(limits)));
    Check(AssignProcessToJobObject(job, process));
  }
}
'@

$env:PSExecutionPolicyPreference = $null # set by -ExecutionPolicy, and not meant for the shells under test
exit [HiddenDesktop]::Run($env:AGENTTERM_HIDDEN_COMMAND, $EndLeftovers)
