# Schema Launcher · Microsoft Client ID

[English](#english) · [Русский](#русский)

## English

**Do not use Schema’s Microsoft Client ID to sign users in to another application.** Schema reserves its Microsoft app registration for Schema Launcher releases and testing explicitly authorized by the maintainers. Players using an official release do not need to register an app.

The Client ID is public. It identifies the app requesting access. Knowing the ID gives you no authority to act as Schema. This policy concerns use of the registration. Your rights to run, study, modify and redistribute the code under [GNU GPLv3](LICENSE) remain unchanged.

### Forks and integrations

- Do not send sign-in or token requests as Schema from a fork, rebranded build, script, website or proxy. Do not imply that Schema or Microsoft approved your app.
- [Register your own app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app). Use its own name and Client ID and obtain any required Minecraft Services approval separately.
- For local testing, set `SCHEMA_MICROSOFT_CLIENT_ID` to your own ID. An unset or empty value falls back to Schema’s built-in ID. Before distributing your app, replace that default or disable Microsoft sign-in when your ID is missing. Test without the environment variable.

### Suspicious sign-in

Cancel unexpected requests. Never share passwords, device codes or tokens. To report impersonation, [request a private contact from the maintainers](https://github.com/alumiteam/schema-launcher/issues/new). Keep sensitive details and logs out of public issues.

## Русский

**Нельзя использовать Microsoft Client ID проекта Schema для входа в другое приложение.** Регистрация предназначена для официальных выпусков Schema Launcher и тестирования с явного разрешения команды. Игрокам, использующим официальный выпуск, регистрировать приложение не нужно.

Client ID публичен. По нему Microsoft определяет, какое приложение запрашивает доступ. Знание идентификатора не даёт полномочий действовать от имени Schema. Политика касается использования регистрации. Права запускать, изучать, изменять и распространять код по [GNU GPLv3](LICENSE) сохраняются.

### Форки и интеграции

- Не отправляйте запросы на вход или получение токенов от имени Schema из форка, переименованной сборки, скрипта, сайта или прокси. Не создавайте впечатление, что Schema или Microsoft одобрили ваше приложение.
- [Зарегистрируйте своё приложение](https://learn.microsoft.com/ru-ru/entra/identity-platform/quickstart-register-app). Используйте собственное название и Client ID. Необходимое одобрение Minecraft Services получите отдельно.
- Для локального тестирования задайте свой ID в `SCHEMA_MICROSOFT_CLIENT_ID`. Если переменная отсутствует или пуста, лаунчер использует встроенный ID Schema. Перед распространением замените встроенное значение или отключите вход через Microsoft при отсутствии своего ID. Проверьте сборку без этой переменной.

### Подозрительный запрос на вход

Отмените неожиданный запрос. Никому не передавайте пароли, коды входа и токены. Если приложение выдаёт себя за Schema, [попросите команду связаться с вами приватно](https://github.com/alumiteam/schema-launcher/issues/new). Не публикуйте личные данные и журналы в открытом обращении.
