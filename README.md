# SIVEN® Móvil

Aplicación móvil Android desarrollada por DST-Bolivia S.R.L.

## Información técnica

- Identificador: com.dstbolivia.siven
- Versión Android: 1.0.2-piloto
- Capacitor: 8.6.3
- Tecnologías: HTML, CSS, JavaScript y Android
- Servidor: https://siven.darckem.dev/movil/

## Requisitos

- Node.js 22 o superior
- Android Studio
- JDK compatible (se recomienda Java 21)
- Android SDK 36

## Instalación y compilación

```bash
npm ci
npx cap sync android
npx cap open android
```

La aplicación se conecta al servidor SIVEN mediante HTTPS.
La carpeta www contiene el código web móvil integrado.

Este repositorio no contiene el backend, bases de datos,
credenciales privadas ni claves de firma de producción.

## Desarrollo

DST-Bolivia S.R.L.
Desarrollando soluciones tecnológicas.

SIVEN® - Todos los derechos reservados.
