### E2E Tests: Empeños

**Suite ID:** `EMPENOS-E2E`
**Feature:** Búsqueda numérica (D9) y reimpresión de cancelados (D8).

## Test Case: `D9-E2E-001` - Búsqueda numérica: exacto, luego "empieza con", nunca "contiene"

**Priority:** `high`

### Flow Steps:
1. Empeños → chip Todo → escribir "175".

### Expected Result:
- Primero #175; luego los que empiezan con 175 (1750…), antes de coincidencias por cédula/nombre.
- No aparecen 1175, 2175, 3175, 4175.

## Test Case: `D8-E2E-001` / `D8-E2E-002` - Cancelar y reimprimir: mismo interés que el original

**Priority:** `critical`

**Preconditions:** #990006 (cuota de ₡10.000 vence hoy) y #990007 (cuota pagada por adelantado, sin interés pendiente).

### Flow Steps:
1. Ficha → Cobrar → botón "Cancelar" (arma interés pendiente + capital completo) → Cobrar → PIN.
2. Leer el PDF del comprobante de cancelación.
3. Chip Todo → misma ficha → Reimprimir → Comprobante → leer el PDF reimpreso.

### Expected Result:
- Empeño queda Cancelado (Estado 4).
- Los montos del PDF reimpreso son idénticos a los del original.
- Con interés: aparece ₡10.000,00. Sin interés: no aparece la suma histórica (₡2.706,00).

## Test Case: `PLAN-E2E-001` - Plan de interés bloqueado en el alta

**Priority:** `critical`

### Flow Steps:
1. Nuevo empeño → cliente E2E CLIENTE PRUEBA → monto ₡40.000.
2. Cerrar el modal sin crear.
3. Mandar el mismo mensaje `crearEmpeno` del shell con OTRO plan activo (PIN de administrador).

### Expected Result:
- El plan = plan activo de mayor id con "Mayor" <= monto y el select está deshabilitado.
- El servidor responde ok:false "El plan de interés no corresponde al monto…"; no se crea el empeño ni se imprime nada.
