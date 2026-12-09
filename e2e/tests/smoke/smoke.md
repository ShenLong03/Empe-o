### E2E Tests: Smoke de toda la app

**Suite ID:** `SMOKE-E2E`
**Feature:** Recorrido general por la versión nueva (grupo B).

## Test Case: `SMOKE-E2E-001` - Ingreso admin y empleado, cerrar sesión
- Admin entra y ve el Tablero; Yendry (Empleado) entra; Cerrar sesión vuelve al ingreso; Admin vuelve a entrar.

## Test Case: `SMOKE-E2E-002` - Empeños: chips y búsqueda por cédula
- Chip Activos con conteo > 0; buscar 909990001 trae solo los empeños de prueba.

## Test Case: `SMOKE-E2E-003` - Crear empeño con plan automático
- Montos ₡700.000 y ₡40.000: el plan elegido = plan activo de mayor id con "Mayor" <= monto (regla de la pantalla) y el select del plan está deshabilitado; se crea con PIN, imprime comprobante y queda Vigente en la base con ese plan.

## Test Case: `SMOKE-E2E-004` - Clientes: lista y alta
- Lista Todos con filas; Nuevo cliente → guardar → existe en la base.

## Test Case: `SMOKE-E2E-005` - Caja: vista previa de cierre
- Aparecen Monto Empeños, Intereses Cobrados, Abonos, Vencimientos, Cancelados y Total Acumulado.

## Test Case: `SMOKE-E2E-006` - Reportes: 4 pestañas
- Ingresos vs. Egresos y Reporte de empeños con KPIs; Cartera vencida (PIN) con filas; Arqueo con filas.

## Test Case: `SMOKE-E2E-007` - Bitácora con PIN y cerrar sesión
- PIN de administrador → tabla con registros → Cerrar sesión.
