
Ma;ana:

COmparar con la plataforma de gabriel y ver que no hace

Que tenga pregutnas frecuentes

Y si hacemos que las historias sean editable su estado desde el app, ejemplo al arrastrasr a la derecha manda la historia directo a estado progres done, mostrnaod primero una alerta de pop up de confirmacion

metricas complementarias para el TL

Resumen semanal automático
Avisos proactivos de riesgo:


El número del tablero. Nadie sabe de memoria que su tablero es el 123. Una vez puestos correo y token, la app podría listar los tableros a los que tiene acceso para elegir el suyo por nombre.





Probar:
Que mostrar de metricas en el caso de los techlead - Ver con gab

Qe hacer si tienen diferente nombre para los boards - Es configurable probar

Si otra persona viene a usar el app como se va configurar



Ideas para agregar valor (vs. "una copia de Jira"):
Jira está pensado para el equipo ("¿cómo va el sprint?"); la app, para la persona ("¿qué hago yo ahora?").
Recomendación: empezar por 1 y 3.

1. Actuar sobre Jira desde la app: mover de estado (arrastrar con confirmación), comentar, marcar impedimento. Pasa de "visor" a "donde trabajo". Ojo: hoy la app solo lee de Jira; esto escribe.
2. Notas privadas por historia y seguimientos: "le pedí el endpoint a Carlos, recuérdame el jueves". Los comentarios de Jira son públicos.
3. Resumen semanal automático: lo que hiciste, cerraste, te devolvieron y desbloqueaste. Para 1:1 y evaluación de desempeño.
4. Avisos proactivos de riesgo: "quedan 2 días y tienes 8 SP sin empezar", "esta historia lleva 3 días en QA".
5. Panel "Mi equipo" para TL (Workload Distribution, Scope Change, Bug Resolution Time, Blocked Issues Rate, Issue Aging completo) + paquete automático para la retro (carry-over, devoluciones, bloqueos con duración).
6. Recursos en contexto: al abrir una historia de cierto componente, mostrar los pasos y comandos relacionados.

Ideas con IA (proveedor enchufable opcional: CLI local / Ollama / API):
7. «Pre-vuelo» de historia antes de empezar: botón "Analizar historia" que lee descripción, criterios de aceptación y comentarios para generar resumen ejecutivo en 3 líneas, ambigüedades/preguntas para el PO y checklist técnico + casos borde de QA (guardable con 1 clic en Notas privadas).
8. Paleta de comandos (⌘K) en lenguaje natural: escribir acciones como "Recuérdame el jueves a las 10 preguntarle a Carlos por VD-245" (crea el recordatorio vinculado a la historia) o buscar recursos por intención sin recordar el título exacto.

Debilidades a resolver: solo lee de Jira; es de una sola persona; instalarla cuesta (Node + terminal); las métricas dependen de los nombres de columnas.
Pitch: "Tu copiloto del sprint. Abres la app a las 9 y en 30 segundos sabes qué te devolvieron, qué está trabado, qué decir en el daily y tus pendientes fuera de Jira. Sin pedir permisos a nadie, y tus datos no salen de tu computadora."
