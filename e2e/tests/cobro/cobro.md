### E2E Tests: Cobro e interés

**Suite ID:** `COBRO-E2E`
**Feature:** Modal "Cobrar / Abonar" (D1/C4, D5, C1, C2).

## Test Case: `D1-E2E-001` / `D5-E2E-001` - Corte HOY: interés + abono aceptado, sin Paga con/Vuelto
**Priority:** `critical`
**Preconditions:** #990001 hecho hace 1 mes exacto, 1ª cuota (₡10.000) vence hoy.
### Flow Steps:
1. Empeños → buscar 990001 → Cobrar.
2. Verificar que "Paga con" y "Vuelto" no se ven; interés pendiente ₡10.000.
3. Abono a capital 10.000 → Cobrar → PIN.
### Expected Result:
- Modal cierra sin error; 2 comprobantes PDF (interés y abono).
- DB: pendiente ₡90.000, pagos Interés + Principal ₡10.000; ninguna cuota futura recibió plata.

## Test Case: `D1-E2E-002` - Corte AYER exige la cuota siguiente
**Priority:** `critical`
1. #990002 (corte ayer) → Cobrar: 2 cuotas, solo la 1ª marcada + abono 10.000 → Cobrar.
- Mensaje "tenés que cubrir TODO el interés pendiente"; DB sin pagos.

## Test Case: `C1-E2E-001` - Vence +1 mes en el día ancla; anular lo devuelve
**Priority:** `critical`
1. #990003 → cobrar la cuota de hoy → Vence = fecha + 4 meses (UI y DB).
2. Pagos → Anular (confirm + PIN admin) → Vence = fecha + 3 meses.

## Test Case: `C2-E2E-001` - Vence editado a mano
1. #990004 (Vence = ancla + 7 días) → cobrar 1 cuota → Vence = editado + 1 mes.

## Test Case: `C2-E2E-002` - Cuota con residuo de céntimos
1. #990005: 1ª cuota con saldo ₡0,40, 2ª vence hoy → marcar hasta la de hoy (₡8.310,40) → cobrar.
- Vence avanza 1 solo mes (ancla + 4), no 2.
