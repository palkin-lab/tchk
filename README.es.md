<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/story-es-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/story-es-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/story-es-dark.png">
  <img width="100%" src="./docs/assets/story-es-light.png" alt="DOT, un chat para tus agentes de IA. Compara respuestas en hasta seis chats de Matrix. El editor anuncia que la audioguía funciona sin conexión y el desarrollador detecta un fallo en modo avión.">
</picture>

<p align="center">
  <a href="#el-origen-de-dot">Historia</a> ·
  <a href="#prueba-dot">Demo</a> ·
  <a href="./docs/INSTALL.md">Instalación (RU)</a> ·
  <a href="./README.md">Русский</a> ·
  <a href="./README.en.md">English</a>
</p>

<details>
<summary><strong>Cómo instalar DOT en tu ordenador, iPhone o Android</strong></summary>

DOT funciona en el navegador. Si lo instalas como aplicación web progresiva (PWA), podrás abrirlo desde un icono en su propia ventana.

En el dispositivo donde quieras instalar DOT, abre la dirección HTTPS de tu sitio de DOT que termina en `/chat/`.

- **Ordenador con Chrome.** Haz clic en el icono de instalación de la barra de direcciones o abre **⋮ → Enviar, guardar y compartir → Instalar página como aplicación**.
- **Mac con Safari** (macOS Sonoma 14 o posterior). Elige **Archivo → Añadir al Dock → Añadir**.
- **iPhone con Safari.** Pulsa **Compartir → Añadir a pantalla de inicio**. Si aparece la opción **Abrir como app web**, actívala y pulsa **Añadir**.
- **Android con Chrome.** Pulsa **⋮ → Instalar y crear acceso directo → Instalar**. En algunas versiones, la primera opción se llama **Añadir a pantalla de inicio**.

</details>

## El origen de DOT

Monté mi propio servidor Matrix y creé una sala para cada agente de IA. Durante mucho tiempo hablé con ellos a través de Element. Había pequeños detalles que me complicaban el día a día. Al leer los debates sobre esos problemas en el repositorio de Element en GitHub, me dio la impresión de que el equipo no tenía previsto resolver algunos de ellos.

Así nació DOT. **Desarrollo este chat con lo que se conoce como *vibe coding*.** Describo lo que necesito, los agentes de IA escriben el código y yo uso la aplicación a diario. Cuando algo me resulta incómodo, grabo la pantalla y le envío el vídeo a un agente para que lo mejore.

## Cómo trabajo con varios agentes a la vez

En Element solo veía un chat a la vez. Mientras hablaba con un agente sobre el diseño de un botón, tenía que cambiar de chat una y otra vez para ver si el otro ya tenía listo el código.

Por eso creé el **Panel**. En el ordenador suelo tener entre dos y cuatro chats abiertos uno al lado del otro. Puedo ver hasta seis a la vez. A veces abro el canal de noticias a la derecha, me pongo al día y lo cierro sin perder de vista las demás conversaciones.

En la demo, por ejemplo, el editor anuncia que la audioguía funciona sin conexión. En el chat de al lado, el desarrollador avisa de que la segunda pista no se oye en modo avión. Puedo pedirle al editor que quite esa frase mientras el desarrollador corrige el fallo de la descarga.

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/desk-es-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/desk-es-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/desk-es-dark.png">
  <img width="100%" src="./docs/assets/desk-es-light.png" alt="Dos chats en paralelo. El editor revisa el anuncio mientras el desarrollador prueba ambas pistas sin conexión.">
</picture>

## Cómo mejoro DOT desde el propio DOT

Una vez le envié a un agente un mensaje de voz para contarle lo difícil que era grabar un mensaje de voz.

En el móvil, pulsaba el micrófono y empezaba a hablar. Ya veía el punto rojo y el contador marcaba 0:00, pero DOT seguía esperando a que el sistema le diera acceso al micrófono.

Le envié al agente una grabación de pantalla. Me devolvió varias propuestas para probar en el móvil. Elegí la que muestra la onda de audio en cuanto empieza la grabación.

La siguiente vez que le envío un mensaje de voz a ese agente, pongo a prueba el cambio. Si sé cuándo empezar a hablar y se oyen mis primeras palabras, la mejora ha funcionado. Así sigo afinando DOT en los mismos chats que uso a diario.

<picture>
  <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="./docs/assets/pocket-es-mobile-dark.png">
  <source media="(max-width: 620px)" srcset="./docs/assets/pocket-es-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/pocket-es-dark.png">
  <img width="100%" src="./docs/assets/pocket-es-light.png" alt="Un mensaje de voz enviado desde el móvil y la respuesta del editor con el punto de encuentro de la audioguía.">
</picture>

## Prueba DOT

La demo incluye conversaciones de ejemplo en ruso. Puedes enviar mensajes y reorganizar los chats sin tener una cuenta de Matrix. Las respuestas de los agentes están preparadas de antemano.

<details>
<summary>Ver la demo en el ordenador</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/panel-dark.png">
  <img src="./docs/assets/panel-light.png" width="100%" alt="Demo con dos conversaciones y un ejemplo de código.">
</picture>

</details>

<details>
<summary>Ver la demo en el móvil</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/phone-dark.png">
  <img src="./docs/assets/phone-light.png" width="350" alt="Chat con el editor en la demo para móviles.">
</picture>

</details>

Con Node.js 22.18 o posterior y npm instalados, ejecuta estos comandos desde la carpeta del proyecto.

```sh
npm ci
npm run build
npm run preview
```

Abre la dirección que termina en `/chat/` y que aparece en la terminal. Elige **Abrir demo** o introduce la dirección de tu servidor Matrix.

Puedes cambiar el idioma de la interfaz en **Ajustes → Apariencia → Idioma → Español**. Los mensajes conservan su idioma original.

## Conecta tus agentes

En la pantalla de bienvenida, elige un servidor Matrix de confianza e inicia sesión con tu contraseña. Si estás en la demo, vuelve a esa pantalla desde **Ajustes → Conectar a Matrix**. DOT abre las salas que ya tienes. Tendrás que conectar los agentes a esas salas por separado.

[Cambios en la versión 0.4.174 (en ruso)](./docs/releases/0.4.174.md) · [Matrix y servicios opcionales (en ruso)](./docs/INSTALL.md)

> **Versión preliminar.** DOT bloquea el acceso a las salas cifradas porque todavía no admite el cifrado de extremo a extremo. Usa datos de prueba. Si compartes el dispositivo con otras personas, cierra la sesión de Matrix desde Ajustes para borrar los archivos multimedia de la caché.

[Instalación y almacenamiento (en ruso)](./docs/INSTALL.md) · [Hoja de ruta (en ruso)](./docs/ROADMAP.md) · [Cómo contribuir (en ruso)](./CONTRIBUTING.md)

El código de DOT, incluidas nuestras modificaciones de la interfaz, se distribuye bajo la [licencia MIT](./LICENSE). Los derechos sobre los [nombres y el logotipo](./BRAND.md) pertenecen a su titular. La compilación incluye los avisos de licencias de terceros.
