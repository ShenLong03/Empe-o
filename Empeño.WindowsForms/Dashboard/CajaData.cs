using Empeño.CommonEF.Enum;
using Empeño.WindowsForms.Data;
using System;
using System.Linq;

namespace Empeño.WindowsForms.Dashboard
{
    // Resumen de caja del día, DESGLOSADO como el clásico (intereses / abonos / prestado).
    // SOLO LECTURA: el cierre formal y el arqueo se hacen en los forms clásicos.
    public static class CajaData
    {
        public static object ResumenHoy(DataContext ctx)
        {
            var hoy = DateTime.Today;
            var man = hoy.AddDays(1);

            // Pago.Monto es solo el interés base; el total cobrado incluye bodegaje + avalúo (MontoTotal).
            double intereses = ctx.Pago.Where(p => p.Fecha >= hoy && p.Fecha < man && p.TipoPago == TipoPago.Interes).Select(p => (double?)(p.Monto + (p.MontoBodega ?? 0) + (p.MontoAvaluo ?? 0))).Sum() ?? 0;
            double abonos = ctx.Pago.Where(p => p.Fecha >= hoy && p.Fecha < man && p.TipoPago == TipoPago.Principal).Select(p => (double?)p.Monto).Sum() ?? 0;
            double cobrado = ctx.Pago.Where(p => p.Fecha >= hoy && p.Fecha < man).Select(p => (double?)(p.Monto + (p.MontoBodega ?? 0) + (p.MontoAvaluo ?? 0))).Sum() ?? 0;
            // Un empeño anulado no salió de caja: no cuenta en lo prestado ni en los empeños del día (igual que el cierre).
            double prestado = ctx.Empenos.Where(e => !e.IsDelete && e.Estado != Estado.Anulado && e.Fecha >= hoy && e.Fecha < man).Select(e => (double?)e.Monto).Sum() ?? 0;
            int nPagos = ctx.Pago.Count(p => p.Fecha >= hoy && p.Fecha < man);
            int nEmp = ctx.Empenos.Count(e => !e.IsDelete && e.Estado != Estado.Anulado && e.Fecha >= hoy && e.Fecha < man);

            return new
            {
                cobrado,
                intereses,
                abonos,
                prestado,
                flujo = cobrado - prestado,
                nPagos,
                nEmp,
                fecha = hoy.ToString("dd/MM/yyyy")
            };
        }

        // Movimientos del día (pagos + empeños nuevos), para llenar la vista de Caja con el detalle
        // de lo que pasó hoy. SOLO LECTURA. Ordenado del más reciente al más antiguo.
        public static object MovimientosHoy(DataContext ctx)
        {
            var hoy = DateTime.Today;
            var man = hoy.AddDays(1);

            var pagos = ctx.Pago.Where(p => p.Fecha >= hoy && p.Fecha < man && !p.Empeno.IsDelete)
                .Select(p => new
                {
                    fecha = p.Fecha,
                    tipo = p.TipoPago == TipoPago.Interes ? "Interés" : "Abono",
                    empenoId = p.EmpenoId,
                    cli = p.Empeno.Cliente != null ? p.Empeno.Cliente.Nombre : "",
                    prenda = p.Empeno.Descripcion,
                    empleado = p.Empleado != null ? p.Empleado.Nombre : "",
                    monto = p.TipoPago == TipoPago.Interes ? (p.Monto + (p.MontoBodega ?? 0) + (p.MontoAvaluo ?? 0)) : p.Monto,
                    entra = true
                }).ToList();

            var empenos = ctx.Empenos.Where(e => !e.IsDelete && e.Estado != Estado.Anulado && e.Fecha >= hoy && e.Fecha < man)
                .Select(e => new
                {
                    fecha = e.Fecha,
                    tipo = "Empeño",
                    empenoId = e.EmpenoId,
                    cli = e.Cliente != null ? e.Cliente.Nombre : "",
                    prenda = e.Descripcion,
                    empleado = e.Empleado != null ? e.Empleado.Nombre : "",
                    monto = e.Monto,
                    entra = false
                }).ToList();

            var movimientos = pagos.Concat(empenos)
                .OrderByDescending(x => x.fecha)
                .Select(x => new
                {
                    hora = x.fecha.ToString("HH:mm"),
                    x.tipo,
                    id = x.empenoId,
                    cli = x.cli,
                    prenda = x.prenda,
                    empleado = x.empleado,
                    monto = x.monto,
                    entra = x.entra
                }).ToList();

            return new { movimientos, total = movimientos.Count };
        }

        // Saldo inicial SUGERIDO para un cierre = el "Acumulado" con el que cerró el cierre ANTERIOR
        // (el más reciente con fecha previa). Así el saldo de apertura se calcula solo, sin pedir nada.
        public static double SaldoInicialSugerido(DataContext ctx, DateTime fecha)
        {
            var f = fecha.Date;
            var prev = ctx.CierreCajas.Where(c => !c.IsDelete && c.Fecha < f)
                .OrderByDescending(c => c.Fecha).FirstOrDefault();
            if (prev == null) return 0;
            var acum = ctx.DetalleCierreCajas
                .Where(d => d.CierreCajaId == prev.CierreCajaId && d.Concepto == "Acumulado")
                .Select(d => (double?)d.Valor).FirstOrDefault();
            return acum ?? 0;
        }

        // Preview del cierre para una fecha (solo lectura). Replica EXACTAMENTE la matemática de
        // frmCierreCaja.ProcessClose() para que lo que se muestra sea idéntico a lo que se guarda.
        public static object CierrePreview(DataContext ctx, DateTime fecha)
        {
            var f = fecha.Date;
            var tomorrow = f.AddDays(1);

            var empeñosActivos = ctx.Empenos.Where(x => !x.IsDelete && (x.Estado == Estado.Vigente
                       || x.Estado == Estado.Pendiente || x.Estado == Estado.Vencido));

            double vencidos = ctx.Empenos.Where(x => !x.IsDelete && x.FechaRetiroAdministrador >= f && x.FechaRetiroAdministrador < tomorrow).ToList().Sum(x => x.MontoPendiente);

            double c1 = empeñosActivos.Where(x => x.Fecha < f
                     && (!x.Retirado || (x.FechaRetiroAdministrador >= f && x.FechaRetiroAdministrador < tomorrow))).Sum(x => x.MontoPendiente);

            // C6: los empeños hechos ESE día que ya no están activos (empeño y retiro el mismo día) ahora entran en
            // "Monto Empeños". Su capital ya venía en el acumulado inicial por medio de su pago (c2c3): se descuenta
            // aquí para que el acumulado del día quede EXACTAMENTE igual que antes. Igual en frmCierreCaja.ProcessClose.
            double empeñosDiaNoActivos = ctx.Empenos.Where(x => !x.IsDelete && (x.Estado == Estado.Cancelado || x.Estado == Estado.Retirado)
                       && x.Fecha >= f && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            double c2c3 = (ctx.Pago.Where(p => p.Fecha >= f && p.TipoPago == TipoPago.Principal).Any()
                ? ctx.Pago.Where(p => p.Fecha >= f && p.TipoPago == TipoPago.Principal).Sum(x => x.Monto)
                : 0) - empeñosDiaNoActivos;

            double acumuladoInicial = c1 + vencidos + c2c3;

            // C6: TODOS los empeños hechos ese día (cualquier estado salvo Anulado), no solo los que siguen activos.
            double montoEmpeñoDia = ctx.Empenos.Where(x => !x.IsDelete && x.Estado != Estado.Anulado && x.Fecha >= f && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            // Se cuenta POR PAGO (no por estado del empeño): el interés cobrado hoy entra al cierre
            // aunque el empeño quede después Retirado / Anulado / Cancelado el mismo día. Debe coincidir
            // con frmCierreCaja.ProcessClose y con el interés del flujo (ResumenHoy).
            double montoInteresDia = ctx.Pago.Where(p => !p.Empeno.IsDelete
                       && p.TipoPago == TipoPago.Interes && p.Fecha >= f && p.Fecha < tomorrow)
                  .ToList().Sum(x => x.Monto);

            double abonoDia = empeñosActivos
                .SelectMany(x => x.Pagos).Where(x => x.TipoPago == TipoPago.Principal && x.Fecha >= f && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            double cancelados = ctx.Empenos.Where(x => !x.IsDelete && (x.Estado == Estado.Cancelado
                     || x.Retirado || x.FechaRetiro != null))
              .SelectMany(x => x.Pagos).Where(x => x.TipoPago == TipoPago.Principal && x.Fecha >= f && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            double acumulado = (acumuladoInicial + montoEmpeñoDia) - (abonoDia + vencidos + cancelados);

            double montoAvaluoDia = ctx.Pago.Where(p => !p.Empeno.IsDelete
                      && p.TipoPago == TipoPago.Interes && p.Fecha >= f && p.Fecha < tomorrow)
                 .ToList().Sum(x => (x.MontoAvaluo ?? 0));

            double montoBodegajeDia = ctx.Pago.Where(p => !p.Empeno.IsDelete
                     && p.TipoPago == TipoPago.Interes && p.Fecha >= f && p.Fecha < tomorrow)
                .ToList().Sum(x => (x.MontoBodega ?? 0));

            var configuracion = ctx.Configuraciones.FirstOrDefault();
            double iva = (montoAvaluoDia + montoBodegajeDia) * ((configuracion != null ? (configuracion.IVA ?? 0) : 0) / 100.0);

            // Orden y nombres como el clásico. El INTERÉS se muestra COMPLETO (interés base + avalúo +
            // bodegaje), que es lo que la persona paga como "interés". Avalúo y bodegaje se muestran igual
            // por aparte pero marcados "(incluido)" con info=true → NO se re-suman al total (evita duplicar).
            // El total queda IDÉNTICO; es solo presentación. No cambia la matemática ni lo guardado.
            var lineas = new[]
            {
                new { concepto = "Monto Empeños", valor = montoEmpeñoDia, info = false },
                new { concepto = "Intereses Cobrados", valor = montoInteresDia + montoAvaluoDia + montoBodegajeDia, info = false },
                new { concepto = "Avalúos (incluido en intereses)", valor = montoAvaluoDia, info = true },
                new { concepto = "Bodegajes (incluido en intereses)", valor = montoBodegajeDia, info = true },
                new { concepto = "Abonos Recibidos", valor = abonoDia, info = false },
                new { concepto = "Monto Vencimientos", valor = vencidos, info = false },
                new { concepto = "Monto Cancelados", valor = cancelados, info = false },
                new { concepto = "Total Acumulado", valor = acumulado, info = false },
                new { concepto = "Total IVA", valor = iva, info = false },
            };

            return new
            {
                fecha = f.ToString("dd/MM/yyyy"),
                prestado = montoEmpeñoDia,
                abonos = abonoDia,
                intereses = montoInteresDia,
                avaluos = montoAvaluoDia,
                bodegajes = montoBodegajeDia,
                retiros = cancelados,
                vencidos,
                acumuladoInicial,
                acumulado,
                iva,
                lineas,
                // Saldo inicial calculado (acumulado del cierre anterior). El front lo muestra y lo guarda.
                saldoInicial = SaldoInicialSugerido(ctx, fecha)
            };
        }

        // Historial de cierres guardados (funcionalidad NUEVA, el clásico no la tenía).
        public static object Historial(DataContext ctx)
        {
            var cierres = ctx.CierreCajas.Where(c => !c.IsDelete).OrderByDescending(c => c.Fecha)
                .Select(c => new
                {
                    c.CierreCajaId,
                    c.Fecha,
                    c.SaldoInicial,
                    emp = c.Empleado.Nombre,
                    acumulado = c.Detalles.Where(d => d.Concepto == "Acumulado").Select(d => (double?)d.Valor).FirstOrDefault()
                })
                .Take(200).ToList()
                .Select(c => new
                {
                    id = c.CierreCajaId,
                    fecha = c.Fecha.ToString("dd/MM/yyyy HH:mm"),
                    empleado = c.emp,
                    saldoInicial = c.SaldoInicial,
                    acumulado = c.acumulado ?? 0
                }).ToList();
            return new { cierres };
        }

        // Detalle de un cierre guardado (para verlo/reimprimirlo desde el historial).
        public static object CierreGuardado(DataContext ctx, int id)
        {
            var c = ctx.CierreCajas.Where(x => x.CierreCajaId == id)
                .Select(x => new { x.CierreCajaId, x.Fecha, x.SaldoInicial, emp = x.Empleado.Nombre }).FirstOrDefault();
            if (c == null) return new { ok = false };
            var lineas = ctx.DetalleCierreCajas.Where(d => d.CierreCajaId == id)
                .Select(d => new { d.Concepto, d.Valor }).ToList()
                .Select(d => new { concepto = d.Concepto, valor = d.Valor }).ToList();
            return new
            {
                ok = true,
                id = c.CierreCajaId,
                fecha = c.Fecha.ToString("dd/MM/yyyy HH:mm"),
                empleado = c.emp,
                saldoInicial = c.SaldoInicial,
                lineas
            };
        }
    }
}
