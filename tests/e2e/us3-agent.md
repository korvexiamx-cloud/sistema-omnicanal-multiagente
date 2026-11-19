# Guion E2E — US3: Agente de IA con acciones tipadas

> Conducido con Playwright (MCP) contra `pnpm dev` con ai-mock
> (`OPENROUTER_BASE_URL` → `/api/dev/ai-mock`) y `AGENT_COALESCE_MS=2000`.

## Preparación

1. En `/agent`: encender el toggle global y agregar una entrada P/R al KB
   ("¿Hacen envíos?" → "Sí, a todo México en 2-5 días").
   ✅ El contador de tamaño del KB refleja la entrada.

## Camino feliz

2. **Respuesta con IA (FR-021)**: inbound "¿hacen envíos a Guadalajara?".
   ✅ Tras el debounce llega UNA respuesta del agente marcada "IA" en el hilo.
3. **Agrupación (FR-024)**: enviar 2 mensajes seguidos (<2s entre ellos).
   ✅ El agente responde UNA sola vez al conjunto.
4. **move_stage (FR-021)**: inbound "me interesa, lo compro".
   ✅ Respuesta del agente + el lead aparece en "Interesado" en el kanban.
5. **Handoff por frase (FR-022/SC-006)**: inbound "quiero hablar con un humano".
   ✅ Badge de atención humana visible en la conversación; la IA queda
   silenciada (mensajes posteriores NO reciben respuesta).
   ✅ "Reactivar IA" desde el panel vuelve a activar al agente.

## Caminos infelices

6. **Toggle global apagado (FR-023)**: apagar el agente → inbound → sin respuesta.
7. **"somos 4 personas"**: NO produce handoff (cubierto por unit test del
   patrón; verificado además con inbound en vivo).
8. **Sin token de IA (FR-026)**: pestañas Agente y Laboratorio muestran estado
   vacío explicativo con acciones deshabilitadas (verificado en el checkpoint
   de compose, donde el entorno arranca sin token).

## Voz del agente: OpenAI o Fish Audio

Cubierto por `tests/unit/fish-speech.test.ts` y `tests/unit/voice-synth.test.ts` (los proveedores van simulados; la voz real
se comprueba a mano con «Probar voz»):

1. Quién pone la voz NO se elige en el CRM: el operador carga (o quita) la key de Fish Audio del negocio desde el
   administrador; con key cargada el agente habla con **Fish Audio**, sin key con **OpenAI**. Los audios que manda el
   cliente se transcriben siempre con OpenAI; esto solo cambia la voz de las respuestas.
2. Con Fish Audio: API key propia (entra y no vuelve a salir; se ven los últimos 4 y se puede quitar), ID de la voz y modelo
   (predeterminado s2.1-pro). **Probar voz** genera una frase con lo guardado y la reproduce ahí mismo.
3. Fish elegido sin key o sin voz: no hay nota de voz (el texto sí sale) y el error dice qué falta; nunca cae a OpenAI sin avisar.
4. Un fallo del proveedor (key mala, sin saldo, voz inexistente, servicio caído) no tumba el turno: se manda el texto y se
   registra el motivo. Sirve igual en «Probar agente» (la nota de voz aparece como mensaje de prueba).

## Seguimientos: uno solo, siempre opcional

Cubierto por `tests/unit/followup-caps.test.ts`:

1. **Retargeting**: UN solo mensaje por racha de silencio. **Seguimiento por inactividad**: UN solo recordatorio por racha.
   Como máximo 2 mensajes automáticos en total hasta que el cliente vuelva a escribir. Ya no hay «Máx. recordatorios»
   (el valor guardado se ignora; un texto viejo que lo traiga se acepta y se ignora).
2. **Siempre opcional y apagados por defecto**: un negocio nuevo arranca con las dos casillas sin marcar; los negocios que
   ya los tenían encendidos los conservan encendidos.
3. Con la reescritura con IA encendida, el prompt le dice que es el único seguimiento (nunca habrá otro).

## Fuentes: búsqueda por código (PDF, CSV, páginas, NocoDB)

Cubierto por `tests/unit/kb-search.test.ts`, `tests/unit/kb-chunks.test.ts` y `tests/unit/nocodb-cache.test.ts`; el SQL real
(tsvector en español, índice GIN, ranking, aislamiento por negocio y escala de 20,000 fragmentos) se comprobó contra un Postgres
de verdad. A mano, tras el deploy:

1. Subir un PDF o CSV grande en Agente → Fuentes: queda cargado entero (hasta 300,000 caracteres) y se parte en fragmentos.
2. Preguntar por algo que SOLO está en una parte del documento («¿cuánto cuesta el servicio B?»): el agente contesta con
   ese dato y no con otro. Un seguimiento corto («¿y cuánto cuesta?») busca con lo que se dijo antes.
3. «Hola» / «gracias» no disparan ninguna búsqueda. Lo que está en otra organización nunca aparece.
4. Las fuentes cargadas ANTES de este cambio se trocean solas la primera vez que el agente las necesita.
5. NocoDB «tabla grande»: sigue consultándose en vivo por cada mensaje; repetir la misma pregunta en menos de 1 minuto no vuelve
   a consultar NocoDB, y un NocoDB lento (más de 6 s) no frena la respuesta.
6. Si la búsqueda por fragmentos fallara, el agente vuelve a recibir el contenido completo (con tope) en vez de quedarse sin él.
