[Setup]
AppId=Forma3D-School-998
AppName=Форма 3D
AppVersion=2.0.1
AppPublisher=Команда проекта «Форма 3D»
AppPublisherURL=https://forma3d.foxrend.com/
DefaultDirName={localappdata}\Programs\Forma 3D
DefaultGroupName=Форма 3D
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputBaseFilename=Forma3D-Windows-Setup
Compression=lzma2
SolidCompression=yes
UninstallDisplayIcon={app}\Forma3D.exe

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"

[Files]
Source: "{#LauncherPath}"; DestDir: "{app}"; DestName: "Forma3D.exe"; Flags: ignoreversion

[Icons]
Name: "{group}\Форма 3D"; Filename: "{app}\Forma3D.exe"

[Run]
Filename: "{app}\Forma3D.exe"; Description: "Открыть «Форма 3D»"; Flags: nowait postinstall skipifsilent
