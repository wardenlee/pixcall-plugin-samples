' Pixcall enhanced filter - external program launcher (v0.7.61, 2026-12-29)
'
' Why this script exists:
'   The plugin's "Open with external program" wants to launch e.g. FastStone with the selected
'   image path. The host plugin API only offers shell.openExternal(url), which runs through
'   Electron/GURL and percent-encodes non-ASCII / spaces in file:// URLs; Windows ShellExecute
'   then cannot find the file (tested: error 0x2), and there is no way to pass arguments.
'   So we go one step around:
'     1) The plugin copies two lines to the clipboard: line 1 = external program path (may be empty),
'        line 2 = file to open;
'     2) The plugin runs this script via a file:// URL (the plugin folder path is plain ASCII);
'     3) This script reads the original wide-char paths from the clipboard and starts the program
'        with WshShell.Run (ShellExecute): program exists -> "program" "file"; empty/missing ->
'        open the file with the system default program.
'   This keeps Chinese / spaces / parentheses as native wide chars, no URL encoding involved.
' NOTE: keep this file ASCII-only - wscript reads .vbs in the system ANSI code page.

Option Explicit
On Error Resume Next

Dim fso, sh, text, lines, exePath, filePath, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

text = ""
text = CreateObject("htmlfile").parentWindow.clipboardData.getData("Text")
If Err.Number <> 0 Then
  Err.Clear
  text = ""
End If

lines = Split(Replace(text & "", vbCrLf, vbLf), vbLf)
exePath = Trim(lines(0) & "")
filePath = ""
If UBound(lines) >= 1 Then filePath = Trim(lines(1) & "")

' Only one line given and it is not an existing program -> treat it as the file to open.
If filePath = "" And exePath <> "" Then
  If Not fso.FileExists(exePath) Then
    filePath = exePath
    exePath = ""
  End If
End If

If filePath = "" Then
  WScript.Quit 0
End If

If Not fso.FileExists(filePath) Then
  MsgBox "File not found:" & vbCrLf & filePath, 48, "Pixcall Filter"
  WScript.Quit 1
End If

If exePath <> "" And fso.FileExists(exePath) Then
  cmd = """" & exePath & """ """ & filePath & """"
Else
  ' No external program configured / path invalid -> fall back to the system default program.
  cmd = """" & filePath & """"
End If

sh.Run cmd, 1, False
WScript.Quit 0
