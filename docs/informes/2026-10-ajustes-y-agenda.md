# Revisión de Ajustes y Agenda (#10) — informe para aprobar

Revisión de lectura: **no se cambió nada** salvo un enlace equivocado (ver 1). Cada punto trae qué encontré, el riesgo y mi propuesta. Marca los que apruebas y los hago en PRs aparte.

## Mapa actual
- **Negocio**: Catálogo · Agenda · Plantillas · Métodos de pago · Marca.
- **Equipo**: Miembros (con las **ubicaciones** del negocio abajo) · Roles · Historial (bitácora).
- **Mi perfil → Agenda y horario**: el horario, descansos, aviso mínimo y bloqueos de cada persona.
- **Negocio → Agenda** conserva: zona horaria, etapa al agendar, seguimiento de citas por resolver, recordatorios, mensajes de cita y asignación automática.

## Hallazgos

### 1. Enlace equivocado (ya corregido en este PR)
En «Dónde y qué atiendes» mandé a crear ubicaciones a *Negocio → Agenda*, pero se crean en **Equipo → Miembros**. Corregido.

### 2. Código muerto: editor de horarios por persona duplicado (propongo borrar)
`agenda-resources-client.tsx` (654 líneas) tiene tres secciones: `catalog` (ubicaciones, la única que se usa), `services` y `agents`. Las dos últimas **no se montan en ninguna pantalla** y `agents` es una copia vieja del editor de horario por persona con «Volver al horario heredado» / «horario por defecto» — justo el concepto que ya no existe.
- Riesgo de dejarlo: alguien lo vuelve a montar y reaparece el «horario general».
- Propuesta: borrar `services` y `agents` (~380 líneas) y dejar solo ubicaciones. Sin cambios visibles.

### 3. El «horario general» sigue vivo por debajo
Ya no hay pantalla, pero `calendar_settings.weekly_hours`, `buffer_minutes`, `min_notice_*`, `max_days_ahead` y `slot_minutes` siguen siendo el **último respaldo** del motor de huecos (`availability.ts`, `pro-agenda.ts`), y `effective.source` aún puede devolver `"general"`.
- Hoy: una persona sin horario propio cae a su ubicación y, si no, a ese respaldo oculto. Si el respaldo está vacío, no atiende («Sin horario»).
- Propuesta (más limpia): quitar el respaldo del cálculo → sin horario propio ni de ubicación = no atiende, y el valor de los demás campos queda como predeterminado interno al crear una persona. Requiere una migración de datos pequeña (copiar el horario general a las personas que hoy lo heredan, para que nadie se quede sin horario).
- **Es la que más impacto tiene y la que más conviene que apruebes con cuidado.**

### 4. Ubicaciones: horario de apertura opcional que limita a todos
Cada ubicación puede tener «horario de apertura» que recorta el de las personas. Está bien, pero el texto no explica que una ubicación **con horario de apertura vacío no limita a nadie** y una **con horario más corto recorta** el de la persona. Propuesta: una línea de ayuda y mostrar el horario efectivo resultante en el perfil de la persona (ya se calcula).

### 5. Dos lugares para configurar la asignación de citas
`AssignmentClient` (Negocio → Agenda) y la asignación de **chats** (Equipo → Miembros) se parecen y usan la misma tabla de organización con nombres casi iguales. No es un bug; sí confunde. Propuesta: rotular claramente «Asignación de **citas**» y «Asignación de **conversaciones**».

### 6. Guardado inconsistente
- Agenda del negocio y perfil ya autoguardan.
- **Agenda por persona** conserva «Guardar agenda» con confirmación 409 (a propósito, mueve citas).
- `AssignmentClient` guarda al instante por campo, sin indicador.
Propuesta: añadir el indicador «Guardado ✓» a `AssignmentClient`; el resto se queda.

### 7. Recordatorios y mensajes de cita
Los recordatorios (Negocio → Agenda) y los mensajes de confirmación/reagendado/cancelación son dos tarjetas separadas con la misma variable `{…}`. Funciona, pero un cambio de nombre de variable en una no se refleja en la otra. Propuesta: lista única de variables disponibles visible en ambas.

### 8. Pequeños de texto
- «Hereda…» y «horario por defecto» (código muerto de 2) mencionan el horario general.
- Falta indicar la zona horaria junto a los huecos de la semana en el perfil.

## Orden sugerido (cada uno en su PR)
1. Borrar el código muerto (2) — bajo riesgo.
2. Rotular las asignaciones y el indicador de guardado (5, 6) — solo UI.
3. Ayuda de ubicaciones (4) y variables de mensajes (7) — solo UI.
4. Quitar el horario general del motor (3) — con migración de datos y tu visto bueno.

## Estado (10-oct-2026)

| # | Punto | Resultado |
|---|---|---|
| 1 | Enlace equivocado | Hecho (PR anterior). |
| 2 | Código muerto de `agenda-resources-client.tsx` | **Hecho**: el archivo pasó de 654 a ~300 líneas (solo ubicaciones). |
| 3 | Quitar el «horario general» del motor | **No se hizo, a propósito.** Ya no hay pantalla que lo edite, pero el respaldo sigue siendo lo que usa un negocio SIN personas de agenda (un solo calendario) y los lugares sin horario propio; quitarlo dejaría a esos negocios sin horario, y la migración de datos no lo evita. Queda como red de seguridad invisible. Si algún día se quiere eliminar, primero hay que decidir qué hace un negocio sin personas. |
| 4 | Ayuda del horario de apertura de las ubicaciones | **Hecho** (texto bajo la casilla). |
| 5 | Rotular las asignaciones | Ya estaba (tarjeta «Reparto del equipo» con «1. Chats nuevos» y «2. Citas»). |
| 6 | Indicador de guardado en la asignación | **Hecho** («Guardando… / Guardado ✓ / No se pudo guardar · Reintentar»). |
| 7 | Lista única de variables de mensajes | Pendiente (solo texto; sin riesgo). |
