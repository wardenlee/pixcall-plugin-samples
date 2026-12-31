' Pixcall enhanced filter - copy files to Windows clipboard (v0.7.63, 2026-12-31)
'
' Why this script exists:
'   The plugin's Ctrl+C / Ctrl+drag puts selected library files on the Windows clipboard as a
'   real file list (CF_HDROP) so they can be pasted into Explorer or other apps.
'   The host plugin API only exposes clipboard.copyText / copyImage - there is no API to put
'   file paths as a file list, and the plugin renderer is sandboxed.
'   So we go one step around:
'     1) The plugin copies newline-separated absolute file paths to the clipboard as text;
'     2) The plugin runs this script via a file:// URL (the plugin folder path is plain ASCII);
'     3) This script reads those paths, writes them to a temp Unicode file, then starts a
'        hidden PowerShell that runs: Set-Clipboard -Path (Get-Content ... -Encoding Unicode)
'        - which replaces the clipboard with the standard Windows file-drop list.
'   Chinese / spaces / parentheses stay native wide chars (no URL encoding involved).
' NOTE: keep this file ASCII-only - wscript reads .vbs in the system ANSI code page.

Option Explicit
On Error Resume Next

Dim fso, sh, text, lines, i, n, tmp, f, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

text = ""
text = CreateObject("htmlfile").parentWindow.clipboardData.getData("Text")
If Err.Number <> 0 Then
  Err.Clear
  text = ""
End If

lines = Split(Replace(text & "", vbCrLf, vbLf), vbLf)
tmp = fso.BuildPath(fso.GetSpecialFolder(2), fso.GetTempName()) & ".txt"
Set f = fso.CreateTextFile(tmp, True, True)
n = 0
For i = 0 To UBound(lines)
  If Trim(lines(i)) <> "" Then
    If fso.FileExists(Trim(lines(i))) Then
      f.WriteLine Trim(lines(i))
      n = n + 1
    End If
  End If
Next
f.Close

If n = 0 Then
  fso.DeleteFile tmp, True
  WScript.Quit 0
End If

' The temp path contains no quote; single quotes are safe inside a PowerShell literal.
cmd = "powershell.exe -NoProfile -STA -WindowStyle Hidden -Command ""Set-Clipboard -Path (Get-Content -LiteralPath '" & tmp & "' -Encoding Unicode)"""
sh.Run cmd, 0, False
WScript.Quit 0
