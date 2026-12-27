# SIVEN® Móvil

Aplicación móvil Android desarrollada por **DST-Bolivia S.R.L.**

[![Último Release](https://img.shields.io/github/v/release/contactodstboliviasrl-code/siven-app?label=release)](https://github.com/contactodstboliviasrl-code/siven-app/releases/latest)

## Descarga

Puedes descargar la última versión estable del APK desde [GitHub Releases](https://github.com/contactodstboliviasrl-code/siven-app/releases/latest).

Cada release incluye el instalador `.apk` y su archivo de verificación `.sha256`.

## Módulos

- **Productos:** registro y edición del catálogo.
- **Inventario:** consulta de existencias y lectura de códigos de barras.
- **Ventas:** registro de ventas por sucursal.
- **Cajas:** apertura, arqueo y cierre de turnos.
- **Reportes:** consulta de indicadores de gestión.

## Información técnica

- **Identificador:** `com.dstbolivia.siven`
- **Versión Android:** `1.0.2`
- **Compatibilidad:** Android 7.0+ (API 24)
- **Tecnologías:** Capacitor 8, HTML, CSS, JavaScript y Android

Este repositorio no contiene el backend, bases de datos, credenciales privadas ni claves de firma de producción.

## Requisitos y compilación

- Node.js 22 o superior
- JDK 21
- Android Studio con Android SDK 36

```bash
npm ci
npx cap sync android
npx cap open android
```

## Desarrollo

**DST-Bolivia S.R.L.** — Desarrollando soluciones tecnológicas.

SIVEN® — Todos los derechos reservados.
