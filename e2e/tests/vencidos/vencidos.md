### E2E Tests: Cartera vencida

**Suite ID:** `VENCIDOS-E2E`
**Feature:** Reportes → Cartera vencida (D4, C5) y reintegro de un vencido sacado (D2).

## Test Case: `D4-E2E-001` - La lista excluye retirados, cancelados y saldo cero
**Priority:** `critical`
**Preconditions:** sembrados #990011 retirado, #990012 cancelado, #990013 vencido con saldo 0, #990014 vencido real.
### Expected Result:
- Aparece #990014; no aparecen #990011/#990012/#990013.
- DB: ningún listado tiene Estado Anulado/Cancelado/Retirado, Retirado=1 ni saldo <= 0.

## Test Case: `C5-E2E-001` - Buscador de Vencidos
**Priority:** `high`
### Flow Steps:
1. Buscar "990014" (exacto primero), "vencido busqueda" (nombre), "909990003" (cédula).
2. Un número real de la cartera con otros que empiezan igual: exacto primero y luego los "empieza con".
3. "zzzz-no-existe" → "Sin coincidencias".

## Test Case: `D2-E2E-001` - Sacar y reintegrar
**Priority:** `critical`
### Flow Steps:
1. Cartera vencida → #990021 → Sacar (confirm) → comprobante PDF; Estado Retirado.
2. Empeños → Todo → #990021 → Estado → Vencido (PIN admin).
3. Activos → #990021 → Vence original → Cobrar la cuota pendiente (PIN).
### Expected Result:
- DB: Estado 2, Retirado=0, Vence = fecha + 3 meses (sin cambios); el cobro registra pago hoy.
