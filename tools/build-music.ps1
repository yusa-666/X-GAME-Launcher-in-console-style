$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$sdk = Join-Path $root '.cache/webview'
$zip = "$sdk.zip"
$bin = Join-Path $root 'resources/bin/music'
New-Item -ItemType Directory -Force $bin, (Split-Path $sdk) | Out-Null
if (!(Test-Path $zip)) {
  Invoke-WebRequest -UseBasicParsing 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg' -OutFile $zip
}
if ((Get-FileHash $zip).Hash -ne 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74') { throw 'Unexpected WebView2 SDK archive' }
Expand-Archive $zip $sdk -Force
Copy-Item "$sdk/lib/net462/Microsoft.Web.WebView2.Core.dll", "$sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll", "$sdk/runtimes/win-x64/native/WebView2Loader.dll", "$sdk/LICENSE.txt", "$sdk/NOTICE.txt" $bin -Force
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /platform:x64 /target:winexe "/out:$bin\XpcMusic.exe" "/r:$bin\Microsoft.Web.WebView2.Core.dll" "/r:$bin\Microsoft.Web.WebView2.WinForms.dll" "$root\native\XpcMusic.cs"
if ($LASTEXITCODE) { throw 'Music helper compilation failed' }
