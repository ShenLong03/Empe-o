using Empeño.CommonEF.Entities;
using Empeño.CommonEF.Enum;
using Empeño.WindowsForms.Data;
using Empeño.WindowsForms.Funciones;
using Microsoft.Office.Interop.Excel;
using Microsoft.Reporting.WinForms.Internal.Soap.ReportingServices2005.Execution;
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Data;
using System.Data.Entity;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Empeño.WindowsForms.Views
{
    public partial class frmCierreCaja : Form
    {
        List<DetalleCierreCaja> detalles = new List<DetalleCierreCaja>();
        DataContext _context = new DataContext();
        Funciones.Funciones funciones = new Funciones.Funciones();
        int empleadoId=0;
        public frmCierreCaja()
        {
            InitializeComponent();
        }

        private void panelCierreInformacion_Paint(object sender, PaintEventArgs e)
        {

        }

        private void panelCierreInformacion_Paint_1(object sender, PaintEventArgs e)
        {

        }

        private void btnGuardarDetalle_Click(object sender, EventArgs e)
        {
            var detalle = new DetalleCierreCaja();

            if (txtConcepto.Text!=string.Empty || txtValor.Text != string.Empty)
            {
                txtValor.Text = txtValor.Text == string.Empty? "0" : txtValor.Text;
                detalle.Concepto = txtConcepto.Text;
                detalle.Valor = double.Parse(txtValor.Text);
                detalles.Add(detalle);
                LoadList();
                txtConcepto.Focus();
            }
        }

        public void LoadList()
        {
            dgvDetalles.DataSource = null;
            textBox1.Text = string.IsNullOrEmpty(textBox1.Text) ? "0.00" : textBox1.Text;
            
            dgvDetalles.DataSource = detalles.Select(x=>new 
            {
                x.Concepto,
               Valor= x.Valor.ToString("N2"),
            }).ToList();
            dgvDetalles.Refresh();           
            txtTotal.Text = ((double.Parse(textBox1.Text) * -1) + detalles.Sum(d => d.Valor)).ToString("N2");
        }

        private async void frmCierreCaja_Load(object sender, EventArgs e)
        {
            try
            {
                //Dura demasiado ejecutando, solo lo vamos a dejar al inicio
                //funciones.ReviewEmpeños();
                txtFecha.Value = DateTime.Today;
                await ProcessClose();
                lblEspere.Visible = false;
            }
            catch (Exception)
            {

            }
        }



        public async Task ProcessClose(DateTime? fechaOverride = null)
        {
            // La ventana de consulta DEBE ser de medianoche a medianoche, IDÉNTICA a CajaData.CierrePreview
            // (que hace fecha.Date, ver CajaData.cs:106). Antes NO se normalizaba: el guardado headless le
            // pega la hora actual a la fecha (frmShell "guardarCierre": fcierre.Date.Add(hora:min)) y el
            // parse clásico usa "dd/MM/yyyy HH:mm", así la ventana quedaba corrida ~un día respecto al modal.
            // Resultado: la IMPRESIÓN sumaba pagos de OTRO tramo horario (interés/avalúo/bodegaje distintos a
            // los del modal). Con .Date la impresión y el modal usan EXACTAMENTE la misma ventana → mismos montos.
            var fecha = (fechaOverride ?? DateTime.ParseExact(txtFecha.Text, "dd/MM/yyyy", CultureInfo.InvariantCulture)).Date;
            var tomorrow = fecha.AddDays(1);
            empleadoId = await funciones.GetEmpleadoIdByUser(Program.Usuario.Usuario);
            empleadoId = empleadoId == null ? 1 : empleadoId;
            var empleado = await _context.Empleados.FindAsync(empleadoId);
            txtEmpleado.Text = empleado.Nombre;
            txtEmpleado.Enabled = false;
            textBox1.Text = "0.00";

            var empeñosActivos = _context.Empenos.Where(x => !x.IsDelete && (x.Estado == Estado.Vigente
                       || x.Estado == Estado.Pendiente || x.Estado == Estado.Vencido));
           

            double? vencidos = _context.Empenos.Where(x => !x.IsDelete && x.FechaRetiroAdministrador >= fecha && x.FechaRetiroAdministrador < tomorrow).ToList().Sum(x => x.MontoPendiente);

            double c1 = empeñosActivos.Where(x => x.Fecha < fecha
                     && (!x.Retirado || (x.FechaRetiroAdministrador >= fecha && x.FechaRetiroAdministrador<tomorrow))).Sum(x => x.MontoPendiente);

            // C6: los empeños hechos ESE día que ya no están activos (empeño y retiro el mismo día) ahora entran en
            // "Monto Empeños". Su capital ya venía en el acumulado inicial por medio de su pago (c2c3): se descuenta
            // aquí para que el acumulado del día quede EXACTAMENTE igual que antes. Igual en CajaData.CierrePreview.
            double empeñosDiaNoActivos = _context.Empenos.Where(x => !x.IsDelete && (x.Estado == Estado.Cancelado || x.Estado == Estado.Retirado)
                       && x.Fecha >= fecha && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            double c2c3 = (_context.Pago.Where(p => p.Fecha >= fecha && p.TipoPago == TipoPago.Principal).Any() ?
                _context.Pago.Where(p => p.Fecha >= fecha && p.TipoPago == TipoPago.Principal).Sum(x=>x.Monto)
                : 0) - empeñosDiaNoActivos;

            double acumuladoInicial = (c1 + (vencidos == null?0: vencidos.Value)) + c2c3;

            //double acumuladoInicial = c1 + c2c3;


            txtAcumuladoInicial.Text = acumuladoInicial.ToString("N2");

           
            // C6: TODOS los empeños hechos ese día (cualquier estado salvo Anulado), no solo los que siguen activos.
            double? montoEmpeñoDia = _context.Empenos.Where(x => !x.IsDelete && x.Estado != Estado.Anulado && x.Fecha >= fecha && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            txtMonto.Text = montoEmpeñoDia != null ? montoEmpeñoDia.Value.ToString("N2") : "0.00";

            // Interés = solo el interés base (Monto). Avalúo y bodegaje se reportan en sus propias
            // líneas (txtAvaluo/txtBodegaje), así que sumar MontoTotal aquí los contaría dos veces.
            // Se cuenta POR PAGO (no por estado del empeño): el interés cobrado hoy entra al cierre
            // aunque el empeño quede después Retirado / Anulado / Cancelado el mismo día.
            double? montoInteresDia = _context.Pago.Where(p => !p.Empeno.IsDelete
                       && p.TipoPago == TipoPago.Interes && p.Fecha >= fecha && p.Fecha < tomorrow)
                  .ToList().Sum(x => x.Monto);

            txtInteres.Text = montoInteresDia != null ? montoInteresDia.Value.ToString("N2") : "0.00";

            double? abonoDia = empeñosActivos
                .SelectMany(x => x.Pagos).Where(x => x.TipoPago == TipoPago.Principal && x.Fecha >=fecha && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            txtAbonos.Text = abonoDia != null ? abonoDia.Value.ToString("N2") : "0.00";   

            txtVencimientos.Text = vencidos != null ? vencidos.Value.ToString("N2") : "0.00";

            double? cancelados = _context.Empenos.Where(x => !x.IsDelete && (x.Estado == Estado.Cancelado
                     || x.Retirado || x.FechaRetiro != null))
              .SelectMany(x => x.Pagos).Where(x => x.TipoPago == TipoPago.Principal && x.Fecha >= fecha && x.Fecha < tomorrow).ToList().Sum(x => x.Monto);

            txtCancelados.Text = cancelados != null ? cancelados.Value.ToString("N2") : "0.00";
            txtAcumulado.Text = ((acumuladoInicial + montoEmpeñoDia) - (abonoDia + vencidos + cancelados)).Value.ToString("N2");

            double? montoAvaluoDia = _context.Pago.Where(p => !p.Empeno.IsDelete
                      && p.TipoPago == TipoPago.Interes && p.Fecha >= fecha && p.Fecha < tomorrow)
                 .ToList().Sum(x => x.MontoAvaluo);

            txtAvaluo.Text = montoAvaluoDia != null ? montoAvaluoDia.Value.ToString("N2") : "0.00";

            double? montoBodegajeDia = _context.Pago.Where(p => !p.Empeno.IsDelete
                     && p.TipoPago == TipoPago.Interes && p.Fecha >= fecha && p.Fecha < tomorrow)
                .ToList().Sum(x => x.MontoBodega);

            txtBodegaje.Text = montoBodegajeDia != null ? montoBodegajeDia.Value.ToString("N2") : "0.00";

            var configuracion = await _context.Configuraciones.FirstOrDefaultAsync();

            double? IVA= ((double)(montoAvaluoDia + montoBodegajeDia) * (double)(configuracion.IVA / 100));

            txtIVA.Text = IVA.Value.ToString("N2");

            detalles.Add(
              new DetalleCierreCaja
              {
                  Concepto = "Empeños",
                  Valor = montoEmpeñoDia != null ? montoEmpeñoDia.Value : 0
              });

            detalles.Add(
            new DetalleCierreCaja
                {
                    Concepto = "Monto de Abonos",
                    Valor = abonoDia != null ? abonoDia.Value : 0
                });

            detalles.Add(
               new DetalleCierreCaja
               {
                   Concepto = "Intereses",
                   Valor = montoInteresDia != null ? montoInteresDia.Value : 0
               });

            detalles.Add(
              new DetalleCierreCaja
              {
                  Concepto = "Avalúos",
                  Valor = montoAvaluoDia != null ? montoAvaluoDia.Value : 0
              });

            detalles.Add(
              new DetalleCierreCaja
              {
                  Concepto = "Bodegajes",
                  Valor = montoBodegajeDia != null ? montoBodegajeDia.Value : 0
              });

            detalles.Add(
               new DetalleCierreCaja
               {
                   Concepto = "Retiros",
                   Valor = cancelados != null ? cancelados.Value : 0
               });

            detalles.Add(
               new DetalleCierreCaja
               {
                   Concepto = "Vencidos",
                   Valor = vencidos != null ? vencidos.Value : 0
               });

            detalles.Add(
               new DetalleCierreCaja
               {
                   Concepto = "Acumulado",
                   Valor = ((acumuladoInicial + montoEmpeñoDia) - (abonoDia + vencidos + cancelados)).Value
               });

            detalles.Add(
               new DetalleCierreCaja
               {
                   Concepto = "IVA",
                   Valor = IVA.Value
               });

            LoadList();
        }


        private void txtConcepto_TextChanged(object sender, EventArgs e)
        {
            if (txtConcepto.Text!=string.Empty)
            {
            }
        }

        private async void btnGuardarCierreCaja_Click(object sender, EventArgs e)
        {
            if (!funciones.ValidatePIN("Empeño"))
                return;

            var fecha = DateTime.ParseExact(txtFecha.Text, "dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture);

            var cierreCaja = new CierreCaja
            {
                Fecha = fecha,
                EmpleadoId = Program.EmpleadoId,
                SaldoInicial=double.Parse(textBox1.Text),
                IsDelete = false,                
            };

            _context.CierreCajas.Add(cierreCaja);
            await _context.SaveChangesAsync();

            detalles.ForEach(d => d.CierreCajaId = cierreCaja.CierreCajaId);
            _context.DetalleCierreCajas.AddRange(detalles);
            await _context.SaveChangesAsync();

            MessageBox.Show("Cierre de caja realizado correctamente!!!", "Información", MessageBoxButtons.OK, MessageBoxIcon.Information);

            Print(cierreCaja);

            var configuracion = _context.Configuraciones.FirstOrDefault();
            if (!string.IsNullOrEmpty(configuracion.EmailNotification))
            {
                EmailFuncion emailFuncion = new EmailFuncion();
                var empleado = await _context.Empleados.FindAsync(Program.EmpleadoId);
                string str = "Se ha realizado el cierre de caja al ser el <b>" + cierreCaja.Fecha.ToLongDateString() + " " + cierreCaja.Fecha.ToLongTimeString() + "</b> por <b>" + empleado.Nombre + "</b>. <br /><br />";
                await emailFuncion.SendMail(configuracion.EmailNotification, "Cierre de Caja " + cierreCaja.Fecha, str, detalles);
            }
            //printDocument1.Print();
           // MessageBox.Show("Imprimiendo...");
        }

        //private void printDocument1_PrintPage(object sender, System.Drawing.Printing.PrintPageEventArgs e)
        //{
        //    this.Dock = DockStyle.None;
        //    this.Width = 800;
        //    this.Height = 600;
        //    Bitmap bm = new Bitmap(800, 600);
        //    this.DrawToBitmap(bm, new Rectangle(0, 0, 800, 600));
        //    e.Graphics.DrawImage(bm, 0, 0);
        //    this.Dock = DockStyle.Fill;
        //}

        private void btnCancelarCierreCaja_Click(object sender, EventArgs e)
        {
            dgvDetalles.DataSource = null;
            dgvDetalles.Rows.Clear();
            dgvDetalles.Refresh();
            txtConcepto.Text = "";
            txtValor.Text = "0";
        }

        private void btnDeleteCierreCaja_Click(object sender, EventArgs e)
        {
            this.Close();
        }

        private void btnCancelar_Click(object sender, EventArgs e)
        {
            txtConcepto.Text = "";
            txtValor.Text = "0";
        }

        private async void btnDeleteDetalle_Click(object sender, EventArgs e)
        {
            var resp = MessageBox.Show("Esta seguro que desea borrar los datos", "Confirmar", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (resp==DialogResult.No)
            {
                return;
            }

            if (dgvDetalles.SelectedRows.Count>0)
            {
                var index=dgvDetalles.SelectedRows[0].Index;

                var detalle= detalles[index];

                detalles.Remove(detalle);
                LoadList();
            }
        }

        #region Funciones
        public async Task Print(CierreCaja cierreCaja)
        {

            var configuracion = await _context.Configuraciones.FirstOrDefaultAsync();

            Microsoft.Office.Interop.Excel.Application cexcel = new Microsoft.Office.Interop.Excel.Application();
            string pathch = Path.GetDirectoryName(System.Windows.Forms.Application.ExecutablePath);
            // MISMA plantilla y formato que el clásico (btnPrint / Cierre.xlsx): "Empeños y Venta", con los valores
            // en la columna 3. La otra plantilla (ComprobanteCierreCaja) salía con las celdas de valor en blanco.
            pathch = $"{pathch}\\Empeños\\Comprobantes\\Cierre.xlsx";
            cexcel.Workbooks.Open(pathch, true, true);
            cexcel.Visible = false;

            // Valores desde la lista `detalles` (headless-safe). Se compara por fragmento ASCII (SIN ñ ni tildes):
            // comparar "Empeños"/"Avalúos" con == fallaba por codificación de la ñ/ú y devolvía 0 (Empeños salía en 0).
            Func<string, double> val = frag => detalles.Where(d => (d.Concepto ?? "").IndexOf(frag, StringComparison.OrdinalIgnoreCase) >= 0).Sum(d => d.Valor);
            double emp = val("Empe");       // Empeños
            double abo = val("Abono");      // Monto de Abonos
            double inte = val("Inter");     // Intereses
            double ava = val("Aval");       // Avalúos
            double bod = val("Bodeg");      // Bodegajes
            double ret = val("Retiro");     // Retiros
            double ven = val("Vencido");    // Vencidos
            double acum = val("Acumulado"); // Acumulado
            double iva = val("IVA");        // IVA
            // Acumulado inicial: inverso de Acumulado = AcumInicial + Empeños - Abonos - Vencidos - Retiros.
            double acumIni = acum - emp + abo + ven + ret;

            cexcel.Cells[2, 1].value = $"Empeños y Venta       {(configuracion != null ? configuracion.Compañia : "")}";
            cexcel.Cells[3, 3].value = cierreCaja.Fecha.ToShortDateString();
            cexcel.Cells[5, 3].value = acumIni.ToString("N2");    // Acumulado Inicial
            cexcel.Cells[6, 3].value = emp.ToString("N2");        // Monto Empeños
            cexcel.Cells[8, 3].value = ava.ToString("N2");        // Monto Avalúos
            cexcel.Cells[10, 3].value = bod.ToString("N2");       // Monto Bodegajes
            cexcel.Cells[12, 3].value = (inte + ava + bod).ToString("N2");   // Monto Intereses = interés base + avalúo + bodegaje del día (pedido del dueño). Avalúo/bodegaje siguen en sus líneas; el acumulado NO se toca (se calcula aparte).
            cexcel.Cells[14, 3].value = abo.ToString("N2");       // Monto Abonos
            cexcel.Cells[16, 3].value = ven.ToString("N2");       // Monto Vencidos
            cexcel.Cells[18, 3].value = ret.ToString("N2");       // Monto Cancelados
            cexcel.Cells[20, 3].value = acum.ToString("N2");      // Acumulado
            cexcel.Cells[22, 3].value = iva.ToString("N2");       // Total IVA
            try
            {
                cexcel.ActiveWindow.SelectedSheets.PrintOut();
            }
            catch
            {
                // Máquina SIN impresora (o falló): exportar el cierre a PDF y abrirlo, así se puede ver/verificar.
                try
                {
                    string dirPdf = Path.GetDirectoryName(System.Windows.Forms.Application.ExecutablePath);
                    string pdf = Path.Combine(dirPdf, "Cierre_" + cierreCaja.CierreCajaId + "_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".pdf");
                    cexcel.ActiveWorkbook.ExportAsFixedFormat(Microsoft.Office.Interop.Excel.XlFixedFormatType.xlTypePDF, pdf);
                    try { System.Diagnostics.Process.Start(pdf); } catch { }
                }
                catch { }
            }
            System.Threading.Thread.Sleep(300);
            cexcel.ActiveWorkbook.Close(false);
            cexcel.Quit();
        }

        // Guardado de cierre reutilizable desde la versión nueva (frmShell), SIN mostrar el formulario:
        // corre el MISMO ProcessClose() (matemática exacta), agrega las líneas manuales, persiste
        // CierreCaja + DetalleCierreCaja, y REUSA el mismo Print (comprobante Excel) y el correo del clásico.
        // La fecha se arma en el llamador (evita el bug de formato "dd/MM/yyyy HH:mm" del botón clásico).
        public async Task<object> GuardarCierreHeadless(DateTime fecha, double saldoInicial, List<DetalleCierreCaja> manuales, int empleadoId)
        {
            await ProcessClose(fecha);                  // usa la fecha RECIBIDA, no el control DateTimePicker (headless-safe: eso lo hacía caer antes de imprimir)
            if (manuales != null)
                manuales.ForEach(d => detalles.Add(d));
            textBox1.Text = saldoInicial.ToString("N2");
            LoadList();                                 // refresca grilla + txtTotal con manuales + saldo inicial

            var cierreCaja = new CierreCaja
            {
                Fecha = fecha,
                EmpleadoId = empleadoId == 0 ? 1 : empleadoId,
                SaldoInicial = saldoInicial,
                IsDelete = false,
            };
            _context.CierreCajas.Add(cierreCaja);
            await _context.SaveChangesAsync();
            detalles.ForEach(d => d.CierreCajaId = cierreCaja.CierreCajaId);
            _context.DetalleCierreCajas.AddRange(detalles);
            await _context.SaveChangesAsync();

            // LOG a archivo (cierre-log.txt en la carpeta de la app) para diagnosticar en la máquina del usuario:
            // no puedo ver la impresión desde el dev, así que grabamos si se llamó a imprimir, si salió OK o el error.
            System.Action<string> logCierre = (msg) =>
            {
                try
                {
                    var lp = System.IO.Path.Combine(System.IO.Path.GetDirectoryName(System.Windows.Forms.Application.ExecutablePath), "cierre-log.txt");
                    System.IO.File.AppendAllText(lp, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + msg + Environment.NewLine);
                }
                catch { }
            };
            logCierre("=== Cierre id=" + cierreCaja.CierreCajaId + " detalles=" + detalles.Count + " empleado=" + cierreCaja.EmpleadoId + " ===");

            // IMPRESIÓN Y CORREO DESACOPLADOS: se IMPRIME el cierre primero; el correo va DESPUÉS y es best-effort.
            // Si el correo falla, NO afecta la impresión ni marca fallo (antes iban en el mismo try y un fallo de
            // correo se disfrazaba de "falló la impresión").
            string warn = null;
            try { logCierre("Print: inicio"); await Print(cierreCaja); logCierre("Print: OK (enviado a la impresora predeterminada)"); }
            catch (Exception ex)
            {
                warn = "El cierre #" + cierreCaja.CierreCajaId + " se guardó, pero NO se pudo imprimir: " + ex.Message + ". Revise que la impresora esté disponible.";
                logCierre("Print: ERROR -> " + ex.ToString());
            }

            try
            {
                var configuracion = _context.Configuraciones.FirstOrDefault();
                if (configuracion != null && !string.IsNullOrEmpty(configuracion.EmailNotification))
                {
                    EmailFuncion emailFuncion = new EmailFuncion();
                    var empleado = await _context.Empleados.FindAsync(empleadoId);
                    string str = "Se ha realizado el cierre de caja al ser el <b>" + cierreCaja.Fecha.ToLongDateString() + " " + cierreCaja.Fecha.ToLongTimeString() + "</b> por <b>" + (empleado != null ? empleado.Nombre : "") + "</b>. <br /><br />";
                    await emailFuncion.SendMail(configuracion.EmailNotification, "Cierre de Caja " + cierreCaja.Fecha, str, detalles);
                }
            }
            catch (Exception) { /* el correo es OPCIONAL: su fallo NO afecta el cierre ni la impresión */ }

            return new { ok = true, id = cierreCaja.CierreCajaId, warn };
        }

        // Reimpresión de un cierre guardado (para el historial de la versión nueva), sin mostrar el form.
        public async Task ReimprimirCierrePorId(int cierreId)
        {
            try
            {
                var cierre = await _context.CierreCajas.FindAsync(cierreId);
                if (cierre == null) return;
                detalles = _context.DetalleCierreCajas.Where(d => d.CierreCajaId == cierreId).ToList();
                txtFecha.Value = cierre.Fecha.Date;
                textBox1.Text = cierre.SaldoInicial.ToString("N2");
                LoadList();
                await Print(cierre);
            }
            catch (Exception)
            {
                MessageBox.Show("No se pudo reimprimir el cierre. Verifique que Microsoft Excel esté disponible.", "Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
        #endregion

        private void textBox1_TextChanged_1(object sender, EventArgs e)
        {
            if (textBox1.Text== string.Empty)
            {
                textBox1.Text = "0";
            }
            double number;
            double.TryParse(textBox1.Text,out number);
            if (number>0)
            {
                txtTotal.Text = ((double.Parse(textBox1.Text) * -1) + detalles.Sum(d => d.Valor)).ToString("N2");
            }
        }

        private void textBox1_Leave(object sender, EventArgs e)
        {
            if (string.IsNullOrEmpty(textBox1.Text))
            {
                textBox1.Text = "0.00";
            }
            double numero = double.Parse(textBox1.Text);
            textBox1.Text = numero.ToString("N2");
        }

        private void txtValor_Leave(object sender, EventArgs e)
        {
            if (string.IsNullOrEmpty(txtValor.Text))
            {
                txtValor.Text = "0.00";
            }
            double numero = double.Parse(txtValor.Text);
            txtValor.Text = numero.ToString("N2");
        }

        private void txtAcumuladoInicial_TextChanged(object sender, EventArgs e)
        {

        }

        private void panel1_Paint(object sender, PaintEventArgs e)
        {

        }

        private void button1_Click(object sender, EventArgs e)
        {
            var detalle = new DetalleCierreCaja();

            if (txtConcepto.Text != string.Empty || txtValor.Text != string.Empty)
            {
                txtValor.Text = txtValor.Text == string.Empty ? "0" : txtValor.Text;
                detalle.Concepto = txtConcepto.Text;
                detalle.Valor = double.Parse(txtValor.Text);
                detalles.Add(detalle);
                LoadList();
                txtConcepto.Focus();
            }
        }

        private async void btnBuscar_Click(object sender, EventArgs e)
        {
            try
            {
                lblEspere.Visible = true;
                await ProcessClose();
                lblEspere.Visible = false;
            }
            catch (Exception)
            {

               
            }
            lblEspere.Visible = false;
        }

        private void button2_Click(object sender, EventArgs e)
        {

        }

    

        private async void btnPrint_Click(object sender, EventArgs e)
        {

            var configuracion = await _context.Configuraciones.FirstOrDefaultAsync();
            Microsoft.Office.Interop.Excel.Application cexcel = new Microsoft.Office.Interop.Excel.Application();
            string pathch = Path.GetDirectoryName(System.Windows.Forms.Application.ExecutablePath);
            pathch = $"{pathch}\\Empeños\\Comprobantes\\Cierre.xlsx";
            cexcel.Workbooks.Open(pathch, true, true);

            cexcel.Visible = false;
            cexcel.Cells[2, 1].value = $"Empeños y Venta       {configuracion.Compañia}";
            cexcel.Cells[3, 3].value = txtFecha.Value.ToShortDateString();
            cexcel.Cells[5, 3].value = txtAcumuladoInicial.Text;
            cexcel.Cells[6, 3].value = txtMonto.Text;
            cexcel.Cells[8, 3].value = txtAvaluo.Text;
            cexcel.Cells[10, 3].value = txtBodegaje.Text;
            cexcel.Cells[12, 3].value = txtInteres.Text;
            cexcel.Cells[14, 3].value = txtAbonos.Text;
            cexcel.Cells[16, 3].value = txtVencimientos.Text;
            cexcel.Cells[18, 3].value = txtCancelados.Text;
            cexcel.Cells[20, 3].value = txtAcumulado.Text;
            cexcel.Cells[22, 3].value = txtIVA.Text;
            cexcel.ActiveWindow.SelectedSheets.PrintOut();
            System.Threading.Thread.Sleep(300);
            cexcel.ActiveWorkbook.Close(false);
            cexcel.Quit();
        }

        private async void btnEnviarCierre_Click(object sender, EventArgs e)
        {
            if (!funciones.ValidatePIN("Empeño"))
                return;

            var fecha = DateTime.ParseExact(txtFecha.Text, "dd/MM/yyyy", CultureInfo.InvariantCulture);

            var cierreCaja = new CierreCaja
            {
                Fecha = fecha,
                EmpleadoId = Program.EmpleadoId,
                SaldoInicial = double.Parse(textBox1.Text),
                IsDelete = false,
            };

            _context.CierreCajas.Add(cierreCaja);
            await _context.SaveChangesAsync();

            detalles.ForEach(d => d.CierreCajaId = cierreCaja.CierreCajaId);
            _context.DetalleCierreCajas.AddRange(detalles);
            await _context.SaveChangesAsync();                       

            var configuracion = _context.Configuraciones.FirstOrDefault();
            if (!string.IsNullOrEmpty(configuracion.EmailNotification))
            {
                EmailFuncion emailFuncion = new EmailFuncion();
                var empleado = await _context.Empleados.FindAsync(Program.EmpleadoId);
                string str = "Se ha realizado el cierre de caja al ser el <b>" + cierreCaja.Fecha.ToLongDateString() + " " + cierreCaja.Fecha.ToLongTimeString() + "</b> por <b>" + empleado.Nombre + "</b>. <br /><br />";
                await emailFuncion.SendMail(configuracion.EmailNotification, "Cierre de Caja " + cierreCaja.Fecha, str, detalles);
                
                MessageBox.Show("Mensaje enviado correctamente", "Información", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private void btnDeleteDetalle_Click_1(object sender, EventArgs e)
        {
            var resp = MessageBox.Show("Esta seguro que desea borrar los datos", "Confirmar", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (resp == DialogResult.No)
            {
                return;
            }

            if (dgvDetalles.SelectedRows.Count > 0)
            {
                var index = dgvDetalles.SelectedRows[0].Index;

                var detalle = detalles[index];

                detalles.Remove(detalle);
                LoadList();
            }
        }

        private void btnCancelar_Click_1(object sender, EventArgs e)
        {
            txtConcepto.Text = "";
            txtValor.Text = "0";
        }
    }
}
