# Instala o programinha que abre a pasta do cliente (icone de pasta em Clientes Armas). Uma vez por computador:
#   powershell -ExecutionPolicy Bypass -File "G:\Meu Drive\controlefinaceirorm-fixed\scripts\abrir-pasta\instalar.ps1"
# Rodar num terminal comum (o registro escrito de dentro do aplicativo do Claude nao vale para o Windows).
# Desinstalar: apagar HKCU:\Software\Classes\passarinho-pasta e a pasta PassarinhoPasta do usuario.
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE 'PassarinhoPasta'
New-Item -ItemType Directory -Force $dir | Out-Null
$exe = Join-Path $dir 'AbrirPasta.exe'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "/out:$exe" (Join-Path $PSScriptRoot 'AbrirPasta.cs')
if ($LASTEXITCODE -ne 0) { throw 'Falhou ao montar o programa' }
$k = 'HKCU:\Software\Classes\passarinho-pasta'
New-Item -Path "$k\shell\open\command" -Force | Out-Null
Set-Item -Path $k -Value 'URL:Pasta do cliente (Passarinho)'
New-ItemProperty -Path $k -Name 'URL Protocol' -Value '' -Force | Out-Null
Set-Item -Path "$k\shell\open\command" -Value ('"{0}" "%1"' -f $exe)
# A Passarinho no Chrome entrega o PDF da GRU direto ao programa (so ela pode chamar: allowed_origins)
$nome = 'br.com.rwinvestimentos.pasta'
$json = Join-Path $dir "$nome.json"
$texto = @{ name = $nome; description = 'Pasta do cliente (Passarinho)'; path = $exe; type = 'stdio'; allowed_origins = @('chrome-extension://dgfmpgonggijlojoficbfbpibempepgj/') } | ConvertTo-Json
[IO.File]::WriteAllText($json, $texto)
$h = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$nome"
New-Item -Path $h -Force | Out-Null
Set-Item -Path $h -Value $json
# No Firefox a permissao e pelo id da extensao (allowed_extensions), num arquivo separado
$jsonF = Join-Path $dir "$nome.firefox.json"
$textoF = @{ name = $nome; description = 'Pasta do cliente (Passarinho)'; path = $exe; type = 'stdio'; allowed_extensions = @('passarinho-cac@rwinvestimentos.com.br') } | ConvertTo-Json
[IO.File]::WriteAllText($jsonF, $textoF)
$hf = "HKCU:\Software\Mozilla\NativeMessagingHosts\$nome"
New-Item -Path $hf -Force | Out-Null
Set-Item -Path $hf -Value $jsonF
# Mozilla: confere atualizacao das extensoes a cada 10 minutos, e nao uma vez por dia (2026-12-31, o usuario pediu para a
# Passarinho se atualizar sozinha e rapido). Vale depois de fechar e abrir o Mozilla. Desfazer: apagar a linha do user.js
$linha = 'user_pref("extensions.update.interval", 600);'
$perfis = Join-Path $env:APPDATA 'Mozilla\Firefox\Profiles'
if (Test-Path $perfis) {
  Get-ChildItem $perfis -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'extensions.json') } | ForEach-Object {
    $u = Join-Path $_.FullName 'user.js'
    $antes = if (Test-Path $u) { [IO.File]::ReadAllText($u) } else { '' }
    if ($antes -notmatch 'extensions\.update\.interval') {
      if ($antes -ne '' -and -not $antes.EndsWith("`n")) { $antes += "`r`n" }
      [IO.File]::WriteAllText($u, $antes + $linha + "`r`n")
      Write-Host 'MOZILLA: atualizacao rapida ligada (feche e abra o Mozilla uma vez)'
    }
  }
}
Write-Host ('INSTALADO ' + (Get-Item "$k\shell\open\command").GetValue(''))
