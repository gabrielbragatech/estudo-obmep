# Estudo OBMEP — abre o app: liga o servidor local (se preciso) e abre a janela.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { $Host.UI.RawUI.WindowTitle = 'Estudo OBMEP' } catch { }

$raiz = Split-Path -Parent $PSScriptRoot
$dados = Join-Path $raiz 'dados'
$arqPorta = Join-Path $dados '.porta'
$versao = '0'
try { $versao = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'versao.txt') -TotalCount 1).Trim() } catch { }

function Aviso([string]$texto, [string]$tipo = 'Information') {
  try {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show($texto, 'Estudo OBMEP', 'OK', $tipo) | Out-Null
  } catch {
    Write-Host $texto
  }
}

function Perguntar([string]$texto) {
  try {
    Add-Type -AssemblyName PresentationFramework
    $r = [System.Windows.MessageBox]::Show($texto, 'Estudo OBMEP', 'OKCancel', 'Question')
    return ($r -eq 'OK')
  } catch {
    return $true
  }
}

function Ping-App([int]$porta) {
  try {
    return Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$porta/api/ping" -TimeoutSec 2
  } catch {
    return $null
  }
}

function Porta-Atual {
  if (Test-Path -LiteralPath $arqPorta) {
    try { return [int]((Get-Content -LiteralPath $arqPorta -TotalCount 1).Trim()) } catch { }
  }
  return 0
}

function Achar-Node {
  $cands = @()
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { $cands += $cmd.Source }
  $cands += (Join-Path $raiz 'runtime\node\node.exe')
  $cands += (Join-Path $env:ProgramFiles 'nodejs\node.exe')
  if (${env:ProgramFiles(x86)}) { $cands += (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe') }
  if ($env:LOCALAPPDATA) { $cands += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe') }
  foreach ($c in $cands) {
    if ($c -and (Test-Path -LiteralPath $c)) {
      try {
        $v = & $c -v 2>$null
        if ($v -match '^v(\d+)\.') {
          if ([int]$Matches[1] -ge 16) { return $c }
        }
      } catch { }
    }
  }
  return $null
}

function Baixar-Node {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $arq = 'win-x64'
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { $arq = 'win-arm64' }
  $base = 'https://nodejs.org/dist/latest-v22.x/'
  $somas = (Invoke-WebRequest -UseBasicParsing -Uri ($base + 'SHASUMS256.txt')).Content
  if ($somas -is [byte[]]) { $somas = [Text.Encoding]::UTF8.GetString($somas) }
  $linha = ($somas -split "`n") | Where-Object { $_ -match ('node-v[\d\.]+-' + $arq + '\.zip') } | Select-Object -First 1
  if (-not $linha) { throw 'Não encontrei o Node.js para Windows no site oficial.' }
  $partes = $linha.Trim() -split '\s+'
  $hashEsperado = $partes[0].ToUpper()
  $nome = $partes[1]
  $zip = Join-Path $env:TEMP $nome
  Write-Host "Baixando $nome ..."
  Invoke-WebRequest -UseBasicParsing -Uri ($base + $nome) -OutFile $zip
  $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToUpper()
  if ($hash -ne $hashEsperado) {
    Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
    throw 'O download do Node.js veio corrompido. Tente abrir o app de novo.'
  }
  $destino = Join-Path $raiz 'runtime'
  New-Item -ItemType Directory -Force -Path $destino | Out-Null
  Expand-Archive -LiteralPath $zip -DestinationPath $destino -Force
  $pasta = Join-Path $destino ($nome -replace '\.zip$', '')
  $final = Join-Path $destino 'node'
  if (Test-Path -LiteralPath $final) { Remove-Item -LiteralPath $final -Recurse -Force }
  Rename-Item -LiteralPath $pasta -NewName 'node'
  Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
  return (Join-Path $final 'node.exe')
}

function Abrir-Janela([string]$url) {
  $chrome = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    $(if (${env:ProgramFiles(x86)}) { Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe' }),
    $(if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe' })
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  $edge = @(
    $(if (${env:ProgramFiles(x86)}) { Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe' }),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  $navegador = $chrome
  if (-not $navegador) { $navegador = $edge }
  if ($navegador) {
    Start-Process -FilePath $navegador -ArgumentList @("--app=$url", '--start-maximized')
  } else {
    Start-Process $url
  }
}

function Criar-Atalho {
  $marca = Join-Path $dados '.atalho-criado'
  if (Test-Path -LiteralPath $marca) { return }
  try {
    $desk = [Environment]::GetFolderPath('Desktop')
    $lnk = Join-Path $desk 'Estudo OBMEP.lnk'
    $ws = New-Object -ComObject WScript.Shell
    $s = $ws.CreateShortcut($lnk)
    $s.TargetPath = Join-Path $raiz 'iniciar.bat'
    $s.WorkingDirectory = $raiz
    $s.IconLocation = (Join-Path $raiz 'web\img\icone.ico') + ',0'
    $s.WindowStyle = 7
    $s.Description = 'Estudo OBMEP: treino do dia, caderno de erros e simulados'
    $s.Save()
    Set-Content -LiteralPath $marca -Value (Get-Date -Format s)
  } catch { }
}

try {
  New-Item -ItemType Directory -Force -Path $dados | Out-Null

  # 1. Já está aberto? Se for de uma versão antiga, fecha e abre a nova.
  $porta = Porta-Atual
  if ($porta -gt 0) {
    $p = Ping-App $porta
    if ($p -and $p.app -eq 'estudo-obmep') {
      if ($p.versao -eq $versao) {
        Criar-Atalho
        Abrir-Janela "http://127.0.0.1:$porta/"
        exit 0
      }
      try { Invoke-RestMethod -UseBasicParsing -Method Post -Uri "http://127.0.0.1:$porta/api/sair" -Headers @{ 'X-App' = 'estudo' } -TimeoutSec 3 | Out-Null } catch { }
      Start-Sleep -Milliseconds 800
    }
  }

  # 2. Node.js (o motor do app).
  $node = Achar-Node
  if (-not $node) {
    $ok = Perguntar "Para funcionar, o app precisa do Node.js, que não está instalado neste computador.`n`nPosso baixar uma cópia (uns 30 MB, do site oficial nodejs.org) que fica só dentro da pasta do app?"
    if (-not $ok) {
      Aviso "Sem o Node.js o app não abre. Você pode instalar pelo site https://nodejs.org (versão LTS) e abrir o app de novo." 'Warning'
      exit 1
    }
    try {
      $node = Baixar-Node
    } catch {
      Aviso ("Não consegui baixar o Node.js: " + $_.Exception.Message + "`n`nInstale pelo site https://nodejs.org (versão LTS) e abra o app de novo.") 'Error'
      exit 1
    }
  }

  # 3. Liga o servidor escondido e espera ele responder.
  if (Test-Path -LiteralPath $arqPorta) { Remove-Item -LiteralPath $arqPorta -Force -ErrorAction SilentlyContinue }
  $script = Join-Path $PSScriptRoot 'server.js'
  Start-Process -FilePath $node -ArgumentList @('"' + $script + '"') -WorkingDirectory $raiz -WindowStyle Hidden
  $pronto = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Milliseconds 300
    $porta = Porta-Atual
    if ($porta -gt 0) {
      $p = Ping-App $porta
      if ($p -and $p.app -eq 'estudo-obmep') { $pronto = $true; break }
    }
  }
  if (-not $pronto) {
    $log = Join-Path $dados 'registro.log'
    Aviso "O servidor do app não respondeu. Veja o arquivo $log e mande o conteúdo para o Claude." 'Error'
    exit 1
  }
  Criar-Atalho
  Abrir-Janela "http://127.0.0.1:$porta/"
  exit 0
} catch {
  Aviso ("Algo deu errado ao abrir o app: " + $_.Exception.Message) 'Error'
  exit 1
}
