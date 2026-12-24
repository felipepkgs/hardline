# Offer the portable client in Default apps for this user. Leave existing defaults alone.
param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
$app = Get-Item -LiteralPath $Executable
if ($app.PSIsContainer -or $app.Extension -ne '.exe') { throw 'Select the Hardline executable.' }

$root = 'HKCU:\Software'
$capabilities = 'Software\Hardline\Capabilities'
$command = '"{0}" "%1"' -f $app.FullName
foreach ($kind in 'Torrent','Magnet') {
    $key = "$root\Classes\Hardline.$kind"
    New-Item -Path "$key\shell\open\command" -Force | Out-Null
    Set-Item -LiteralPath "$key\shell\open\command" -Value $command
    if ($kind -eq 'Magnet') {
        Set-ItemProperty -LiteralPath $key -Name 'URL Protocol' -Value ''
    }
    if ((Get-Item -LiteralPath "$key\shell\open\command").GetValue('') -ne $command) {
        throw "Failed to register $kind"
    }
}
$cap = "HKCU:\$capabilities"
foreach ($group in 'FileAssociations','URLAssociations') {
    New-Item -Path "$cap\$group" -Force | Out-Null
}
Set-ItemProperty -LiteralPath $cap -Name ApplicationDescription -Value 'Hardline torrent client'
Set-ItemProperty -LiteralPath $cap -Name ApplicationName -Value Hardline
Set-ItemProperty -LiteralPath "$cap\FileAssociations" -Name '.torrent' -Value Hardline.Torrent
Set-ItemProperty -LiteralPath "$cap\URLAssociations" -Name magnet -Value Hardline.Magnet
if (-not (Test-Path -LiteralPath "$root\RegisteredApplications")) {
    New-Item -Path "$root\RegisteredApplications" | Out-Null
}
Set-ItemProperty -LiteralPath "$root\RegisteredApplications" -Name Hardline -Value $capabilities
