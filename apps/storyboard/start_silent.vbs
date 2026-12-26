Option Explicit
Dim fso, shell, scriptDir, venvPyw, appScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
venvPyw = scriptDir & "\backend\.venv\Scripts\pythonw.exe"
appScript = scriptDir & "\desktop_app.py"

shell.CurrentDirectory = scriptDir

If fso.FileExists(venvPyw) Then
    cmd = """" & venvPyw & """ """ & appScript & """"
Else
    cmd = "pythonw.exe """ & appScript & """"
End If

' 0 = hidden window, False = non-blocking
shell.Run cmd, 0, False
