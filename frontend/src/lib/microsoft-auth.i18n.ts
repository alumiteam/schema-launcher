export const microsoftAuthTranslations = {
  accountCopyCode: [
    'Copy code',
    'Копировать код',
    'Копіювати код',
    'Copiar código',
  ],
  accountCodeCopied: [
    'Code copied',
    'Код скопирован',
    'Код скопійовано',
    'Código copiado',
  ],
  accountCodeCopyFailed: [
    'Could not copy the code. Select it and copy manually.',
    'Не удалось скопировать код. Выделите его и скопируйте вручную.',
    'Не вдалося скопіювати код. Виділіть його та скопіюйте вручну.',
    'No se pudo copiar el código. Selecciónalo y cópialo manualmente.',
  ],
  accountMicrosoftConfigurationMissing: [
    'Microsoft Application (client) ID is missing or invalid in the launcher configuration.',
    'В конфигурации лаунчера отсутствует или неверно указан Microsoft Application (client) ID.',
    'У конфігурації лаунчера відсутній або неправильно вказаний Microsoft Application (client) ID.',
    'Falta el Application (client) ID de Microsoft o es incorrecto en la configuración del launcher.',
  ],
  accountPublicClient: [
    'Microsoft blocked device sign-in for this app. In Microsoft Entra → App registrations → Authentication, enable Allow public client flows and save, then retry.',
    'Microsoft запретил вход по коду для этого приложения. В Microsoft Entra → App registrations → Authentication включи Allow public client flows, сохрани и повтори вход.',
    'Microsoft заборонив вхід за кодом для цього застосунку. У Microsoft Entra → App registrations → Authentication увімкни Allow public client flows, збережи й повтори вхід.',
    'Microsoft bloqueó el acceso por código para esta aplicación. En Microsoft Entra → App registrations → Authentication activa Allow public client flows, guarda y reintenta.',
  ],
  accountClientConfiguration: [
    'Microsoft rejected this app registration. Check the Application (client) ID, support for personal Microsoft accounts, and Allow public client flows in Microsoft Entra.',
    'Microsoft отклонил регистрацию приложения. Проверь Application (client) ID, поддержку личных Microsoft-аккаунтов и Allow public client flows в Microsoft Entra.',
    'Microsoft відхилив реєстрацію застосунку. Перевір Application (client) ID, підтримку особистих Microsoft-акаунтів і Allow public client flows у Microsoft Entra.',
    'Microsoft rechazó el registro de la aplicación. Revisa el Application (client) ID, las cuentas personales y Allow public client flows en Microsoft Entra.',
  ],
  accountMinecraftAccess: [
    'Minecraft Services returned Invalid app registration. The launcher developer must request approval for this Application (client) ID through AppID Review. Retry after approval.',
    'Minecraft Services вернул Invalid app registration. Разработчику лаунчера нужно подать этот Application (client) ID на одобрение через AppID Review. После одобрения повтори вход.',
    'Minecraft Services повернув Invalid app registration. Розробнику лаунчера потрібно подати цей Application (client) ID на схвалення через AppID Review. Після схвалення повтори вхід.',
    'Minecraft Services devolvió Invalid app registration. El desarrollador debe solicitar la aprobación de este Application (client) ID mediante AppID Review. Reintenta tras la aprobación.',
  ],
  accountMinecraftForbidden: [
    'Microsoft and Xbox sign-in completed, but Minecraft Services denied access (HTTP 403). Open the technical details below to help diagnose the response.',
    'Вход Microsoft и Xbox выполнен, но Minecraft Services отказал в доступе (HTTP 403). Открой технические сведения ниже для диагностики ответа.',
    'Вхід Microsoft і Xbox виконано, але Minecraft Services відмовив у доступі (HTTP 403). Відкрий технічні відомості нижче для діагностики відповіді.',
    'El acceso a Microsoft y Xbox se completó, pero Minecraft Services denegó el acceso (HTTP 403). Abre los detalles técnicos para diagnosticar la respuesta.',
  ],
  accountAuthDetails: [
    'Technical details',
    'Технические сведения',
    'Технічні відомості',
    'Detalles técnicos',
  ],
  accountMinecraftApproval: [
    'Open AppID Review',
    'Открыть AppID Review',
    'Відкрити AppID Review',
    'Abrir AppID Review',
  ],
} as const;
