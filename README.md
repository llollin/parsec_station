<p align="center">
  <img src="docs/logo.png" width="128" alt="Логотип Parsec Station">
</p>

<h1 align="center">Parsec Station</h1>

<p align="center">
  SSH, SFTP, FTP, RDP, VNC, Telnet, COM-порт и локальная консоль в одном окне.<br>
  <em>One desktop window for remote servers. Windows, macOS and Linux.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.2.0-3b82f6" alt="версия 0.2.0">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-22c55e" alt="лицензия MIT"></a>
  <img src="https://img.shields.io/badge/Tauri-2-24c8db" alt="Tauri 2">
  <img src="https://img.shields.io/badge/Vue-3-42b883" alt="Vue 3">
  <img src="https://img.shields.io/badge/Rust-2021-dea584" alt="Rust">
</p>

Один список сессий вместо отдельных PuTTY, WinSCP и mstsc. Пароли лежат в системном хранилище — Диспетчер учётных данных Windows, Связка ключей macOS, Secret Service в Linux. Список серверов остаётся на этом компьютере: наружу уходит соединение с выбранным сервером и, если проверка включена, запрос обновления.

Интерфейс на русском и английском. Справка с поиском открывается по F1.

## Скриншоты

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/welcome.png" alt="Стартовый экран: папки сессий и недавние подключения">
      <br><sub>Стартовый экран</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/terminal.png" alt="Вкладка SSH-терминала">
      <br><sub>Терминал</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/files.png" alt="Две панели: этот компьютер и сервер">
      <br><sub>Файлы</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/settings.png" alt="Цветовые схемы в настройках">
      <br><sub>Настройки</sub>
    </td>
  </tr>
</table>

На скриншотах — интерфейс с примерным списком сессий.

## Подключения

| | Что открывается | Порт |
|---|---|---|
| **SSH** | Терминал. Пароль или ключ, в том числе PuTTY `.ppk`. Jump host, проброс портов (`-L`, `-R`, SOCKS `-D`), X11 | 22 |
| **SFTP** | Две панели поверх SSH: копирование, chmod, правка файла во внешнем редакторе, перетаскивание из проводника | 22 |
| **FTP / FTPS** | Те же две панели. Анонимный вход и явный TLS | 21 |
| **RDP** | Встроенный просмотрщик с общим буфером или mstsc / xfreerdp: диски, принтеры, звук, полный экран, RD Gateway | 3389 |
| **VNC** | Встроенный просмотрщик, есть режим только просмотра | 5900 |
| **Telnet** | Терминал для оборудования и старых систем | 23 |
| **Serial** | COM-порт: скорость, биты, чётность, стоп-биты, управление потоком | — |
| **Shell** | Командная строка этого компьютера: PowerShell, cmd, WSL, Git Bash или своя команда и папка | — |

Нажмите **Ctrl+P** или **+** на панели вкладок, чтобы найти сессию или создать новую. Папки и сессии можно перетаскивать, отмечать цветом и снабжать своими значками. Для групповых действий выделите сессии с **Ctrl** или **Shift**.

В файловом менеджере есть история переходов, закладки удалённых папок и очередь фоновых передач. Синхронизация сравнивает папки по размеру и доступному времени изменения файлов. Вы выбираете направление и подтверждаете замены. Файлы, которые есть только в папке назначения, остаются на месте.

Макросы поддерживают папки, параметры, привязку к сессии и сочетания **Ctrl+Alt+1…9**. Скрипт `.sh` можно импортировать или связать с локальным файлом, который Parsec перечитает перед запуском.

Импорт читает файлы MobaXterm (`.mxtsessions`); экспорт — JSON, пароли по желанию шифруются отдельным паролем.

Вкладки не рвут уже открытые соединения. В режиме плитки **MultiExec** шлёт ввод из одного терминала во все подключённые. Есть поиск по выводу, журнал сессии и возврат в ту же папку после переподключения. Для Linux в строке состояния видны задержка, CPU, память, сеть и диск.

Цветовые схемы раскрашивают и окно, и терминал. Тему из расширения VS Code можно импортировать файлом.

Обновления приходят с [GitHub Releases](https://github.com/llollin/parsec_station/releases), приложение проверяет подпись обновления, скачивание начинается по кнопке. Проверку можно выключить в настройках.

## Сборка из исходников

Готовые сборки — в [Releases](https://github.com/llollin/parsec_station/releases): установщик NSIS и `.msi` для Windows, `.deb`, `.rpm` и AppImage для Linux, `.dmg` и updater-пакет для macOS. Для сборки из исходников нужны [зависимости Tauri 2](https://v2.tauri.app/start/prerequisites/): Node.js, Rust и системный WebView (в Windows — WebView2).

```bash
npm install
npm run tauri:dev     # окно приложения
npm test              # тесты интерфейса
npm run tauri:build   # установщик в src-tauri/target/release/bundle
```

Без ключа подписи обновлений сборка тоже проходит: файлы `.sig` просто не создаются. Сам ключ в репозиторий не входит, по умолчанию он лежит в `~/.tauri/parsec.key`. Пакет в npm не публикуется (`"private": true` в `package.json`).

Vue 3, TypeScript, Vite, Pinia, [xterm.js](https://xtermjs.org/). Окно и протоколы — [Tauri 2](https://v2.tauri.app/) и Rust: russh, IronRDP, vnc-rs, suppaftp, serialport. Пароли читает keyring.

## Участие

Ошибки и идеи — в Issues, правки — через pull request. Можно писать по-русски и по-английски. Подробности в [CONTRIBUTING.md](CONTRIBUTING.md), правила общения в [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

Уязвимости присылайте на [support@llollin.ru](mailto:support@llollin.ru), не в публичный issue — см. [SECURITY.md](SECURITY.md). Что хранится на диске и куда уходит запрос обновления — в [PRIVACY.md](PRIVACY.md).

## Лицензия

Код Parsec Station — [MIT](LICENSE). © 2026 Ruslan Demyanchenko.

Зависимости из `package.json` и `src-tauri/Cargo.toml` остаются под своими лицензиями.

В заголовке окна этой версии пока короткое имя Parsec. Проект не связан с [Parsec](https://parsec.app).
