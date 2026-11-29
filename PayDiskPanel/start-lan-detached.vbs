Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
' 0 = hidden window, False = do not wait (fully detached)
sh.Run "cmd /c start-lan.cmd", 0, False
