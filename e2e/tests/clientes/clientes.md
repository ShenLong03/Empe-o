### E2E Tests: Clientes

**Suite ID:** `CLIENTES-E2E`
**Feature:** Editar cliente sin PIN (C3) y alta de cliente (smoke).

## Test Case: `C3-E2E-001` - Empleado corrige el nombre sin PIN; Bitácora a su nombre

**Priority:** `critical`

**Preconditions:**
- App recién abierta (sin PIN previo de otro usuario en la sesión), ingreso como Yendry (perfil Empleado).
- Cliente sembrado "E2E NOMBRE MAL ESCRITO" (cédula 909990002).

### Flow Steps:
1. Clientes → Todos → buscar y seleccionar el cliente → Editar.
2. Cambiar nombre a "E2E NOMBRE CORREGIDO" → Guardar cambios.
3. Bitácora (PIN de administrador) → buscar "E2E NOMBRE CORREGIDO".

### Expected Result:
- No se pide PIN ni sale aviso; el modal cierra y la lista muestra el nombre nuevo.
- DB: nombre actualizado; 1 fila de Bitácora Cliente/Editar con Usuario=Yendry, EmpleadoId=5.
- La Bitácora en pantalla muestra la fila "Editar" con usuario Yendry.
