param(
    [string]$Sdk = (Join-Path $env:LOCALAPPDATA 'Android/Sdk'),
    [Parameter(Mandatory = $true)][string]$JavaHome,
    [string]$EcjJar,
    [string]$R8Jar,
    [string]$DependencyCache = (Join-Path $env:TEMP 'forma-android-tools'),
    [string]$SigningKey = (Join-Path $PSScriptRoot '.local/forma-signing.keystore'),
    [string]$Output = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) 'Forma 3D - Android.apk'),
    [switch]$DebugWeb
)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $Sdk 'build-tools/35.0.0'
$library = Join-Path $Sdk 'platforms/android-36/android.jar'
$javaBin = Join-Path $JavaHome 'bin'
$tempRoot = (Resolve-Path $env:TEMP).Path
$stage = Join-Path $tempRoot ('forma-apk-' + [Guid]::NewGuid().ToString('N'))
$classes = Join-Path $stage 'classes'
$resources = Join-Path $stage 'res'
$assets = Join-Path $stage 'assets'
$env:JAVA_HOME = $JavaHome

function Check-Exit($name) {
    if ($LASTEXITCODE -ne 0) { throw "$name failed ($LASTEXITCODE)." }
}
function Dependency($name, $path, $hash) {
    $destination = Join-Path $DependencyCache $name
    if (!(Test-Path -LiteralPath $destination)) {
        $downloadPath = $destination + '.download'
        Invoke-WebRequest -Uri ("https://dl.google.com/dl/android/maven2/" + $path) -OutFile $downloadPath
        if ((Get-FileHash -LiteralPath $downloadPath -Algorithm SHA256).Hash -ne $hash) {
            throw "Checksum mismatch for $name."
        }
        Move-Item -LiteralPath $downloadPath -Destination $destination
    }
    if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ne $hash) {
        throw "Checksum mismatch for $name in $DependencyCache."
    }
    return $destination
}

New-Item -ItemType Directory -Force $classes,(Join-Path $resources 'drawable'),(Join-Path $resources 'values'),$assets,$DependencyCache | Out-Null
try {
    $arcore = Dependency 'arcore-1.51.0.aar' 'com/google/ar/core/1.51.0/core-1.51.0.aar' '7552E2D48082C101E9D0CA63103822FF810F6D865D4FB26F2B7FE13C2CECDC06'
    $annotations = Dependency 'annotation-1.3.0.jar' 'androidx/annotation/annotation/1.3.0/annotation-1.3.0.jar' '97DC45AFEFE3A1E421DA42B8B6E9F90491477C45FC6178203E3A5E8A05EE8553'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($arcore, "$stage/arcore")
    $classpath = "$library;$stage/arcore/classes.jar;$annotations"

    Push-Location $project
    try {
        node node_modules/vite/bin/vite.js build --outDir "$assets/editor" --base=./
        Check-Exit 'Editor assets'
    } finally { Pop-Location }
    Copy-Item -LiteralPath (Join-Path $project 'public/forma-icon-192.png') -Destination (Join-Path $resources 'drawable/forma.png')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'styles.xml') -Destination (Join-Path $resources 'values/styles.xml')
    if ($DebugWeb) {
        Set-Content -LiteralPath (Join-Path $resources 'values/debug.xml') -Encoding utf8 -Value '<resources><bool name="debug_web">true</bool></resources>'
    }
    & "$tools/aapt2.exe" compile --dir $resources -o "$stage/compiled.zip"
    Check-Exit 'Resources'
    & "$tools/aapt2.exe" link --manifest "$PSScriptRoot/AndroidManifest.xml" -I $library -A $assets -o "$stage/unsigned.apk" "$stage/compiled.zip"
    Check-Exit 'Android manifest'
    $sources = @(Get-ChildItem -LiteralPath $PSScriptRoot -File -Filter '*.java' | Select-Object -ExpandProperty FullName)
    if ($EcjJar) {
        & "$javaBin/java.exe" -jar $EcjJar -encoding UTF-8 -source 1.8 -target 1.8 -classpath $classpath -d $classes @sources
    } else {
        & "$javaBin/javac.exe" -encoding UTF-8 --release 8 -classpath $classpath -d $classes @sources
    }
    Check-Exit 'Java compile'
    $inputs = @(Get-ChildItem -LiteralPath $classes -Recurse -Filter '*.class' | Select-Object -ExpandProperty FullName)
    $inputs += @("$stage/arcore/classes.jar", $annotations)
    if ($R8Jar) {
        & "$javaBin/java.exe" -cp $R8Jar com.android.tools.r8.D8 --release --min-api 26 --lib $library --output $stage @inputs
    } else {
        & "$tools/d8.bat" --release --min-api 26 --lib $library --output $stage @inputs
    }
    Check-Exit 'DEX compile'
    python "$PSScriptRoot/package-apk.py" $stage
    Check-Exit 'APK assembly'
    & "$tools/zipalign.exe" -P 16 -f 4 "$stage/assembled.apk" "$stage/ready.apk"
    Check-Exit 'APK alignment'
    if (!(Test-Path -LiteralPath $SigningKey)) {
        $keyFolder = Split-Path -Parent ([IO.Path]::GetFullPath($SigningKey))
        New-Item -ItemType Directory -Path $keyFolder -Force | Out-Null
        $previousKey = Join-Path $env:TEMP 'forma-android-debug.keystore'
        if ($SigningKey -eq (Join-Path $PSScriptRoot '.local/forma-signing.keystore') -and (Test-Path -LiteralPath $previousKey)) {
            Copy-Item -LiteralPath $previousKey -Destination $SigningKey
        }
    }
    if (!(Test-Path -LiteralPath $SigningKey)) {
        & "$javaBin/keytool.exe" -genkeypair -keyalg RSA -keysize 2048 -validity 10000 -alias androiddebugkey -keystore $SigningKey -storepass android -keypass android -dname 'CN=Forma 3D test distribution'
        Check-Exit 'Local test key'
    }
    & "$tools/apksigner.bat" sign --v4-signing-enabled false --ks $SigningKey --ks-pass pass:android --key-pass pass:android --out "$stage/signed.apk" "$stage/ready.apk"
    Check-Exit 'APK signing'
    & "$tools/apksigner.bat" verify --verbose "$stage/signed.apk"
    Check-Exit 'Signature check'
    & "$tools/zipalign.exe" -P 16 -c 4 "$stage/signed.apk"
    Check-Exit 'Verify alignment'
    Copy-Item -LiteralPath "$stage/signed.apk" -Destination $Output -Force
    Write-Output $Output
} finally {
    $resolved = (Resolve-Path -LiteralPath $stage).Path
    if ($resolved -eq $stage -and (Split-Path -Parent $resolved) -eq $tempRoot) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
