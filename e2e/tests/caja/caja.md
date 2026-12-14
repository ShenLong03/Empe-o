### E2E Tests: Caja

**Suite ID:** `CAJA-E2E`
**Feature:** Vista previa del cierre de caja (C6 + smoke).

## Test Case: `C6-E2E-001` - Empeño y retiro el mismo día en el cierre

**Priority:** `critical`

### Flow Steps:
1. Caja → Realizar cierre de caja → leer líneas (antes) → Cancelar.
2. Empeños → Nuevo empeño: E2E CLIENTE PRUEBA, ₡50.000 (solo comprobante, PIN).
3. Ficha → Cobrar → "Cancelar" (1ª cuota ₡5.000 + capital ₡50.000) → Cobrar (PIN).
4. Caja → cierre → leer líneas (después).

### Expected Result:
- Monto Empeños +₡50.000 y Monto Cancelados +₡50.000.
- Intereses Cobrados + el interés cobrado.
- Total Acumulado (capital en la calle) sin cambio.

### Notes:
- La app exige pagar la 1ª cuota (₡5.000) para retirar un empeño el mismo día; se deja como observación para confirmar con el dueño.

## Test Case: `ANUL-E2E-001` - Empeño de hoy anulado: sale de los contadores del día

**Priority:** `critical`

### Flow Steps:
1. Caja → cierre (antes) → Cancelar; leer KPIs y movimientos de Caja, egresos de hoy (reporte Ingresos vs. Egresos y serie del tablero) y la barra del día de Empeños.
2. Nuevo empeño de ₡35.000 a E2E CLIENTE PRUEBA (solo comprobante, PIN).
3. Ficha → Estado → Anulado (PIN de administrador).

### Expected Result:
- Con el empeño vigente: Prestado hoy +₡35.000, empeños del día +1, movimientos +1, egresos de hoy +₡35.000.
- Ya anulado: todos esos valores vuelven a los de antes y el empeño no aparece en los movimientos ni en los egresos.
- Cierre: Monto Empeños y Total Acumulado iguales a los de antes (el cierre ya excluía los anulados).
