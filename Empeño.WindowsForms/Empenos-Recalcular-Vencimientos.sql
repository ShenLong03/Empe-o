/* =====================================================================================
   RECALCULAR LA FECHA DE VENCIMIENTO DE LOS EMPENOS ACTIVOS  (v2.5.26 - pedidos C1/C2)
   -------------------------------------------------------------------------------------
   Hasta v2.5.25 el vencimiento se desfaso en dos sentidos:
     - C1 (Vence CORTO): los empenos creados con la version nueva antes de v2.5.2
       nacieron venciendo al mes (no al plazo configurado); quedaron 2 meses atras.
     - C2 (Vence LARGO): cuotas viejas con residuo float (Pagado 3025,9999999999995 de
       3026) entraban al reparto del pago, se "completaban" con 1e-12 y cada una sumaba
       un mes. Un solo pago podia mover el vencimiento muchos meses hacia adelante.
   v2.5.26 ya no genera el desfase (el pago avanza el Vence guardado solo por las cuotas
   que completa y respeta las ediciones manuales), pero NO corrige lo ya guardado: este
   script es la UNICA via para corregirlo, empeno por empeno, revisado por una persona
   en cada local.

   VENCE ESPERADO (referencia del diagnostico):
     Vence = Fecha.AddMonths(k + plazo)
       k     = meses entre la Fecha del empeno y el vencimiento de la ULTIMA cuota
               pagada completa (Pagado > 0 y saldo menor a 1 colon). 0 si no hay.
       plazo = Meses del plan; si el plan tiene 0, Configuraciones.Meses; si es 0, 3.
       Si el empeno tiene prorroga, nunca queda antes de (fecha de la ultima
       prorroga + sus dias).

   OJO: un Vence editado a mano a proposito tambien aparece como diferencia. Por eso el
   diagnostico se REVISA antes de aplicar. Se marcan "REVISAR MANUALMENTE":
     - todo Vence MAS LARGO que el esperado (puede ser C2 o una edicion manual valida);
     - los Vence mas cortos por meses de empenos creados ANTES de @InicioVersionNueva
       (sistema viejo; en la base de prueba D'Santi: #1233, #1326, #1328, #1424).
   Los marcados no se tocan salvo que se ponga @INCLUIR_REVISAR = 1.

   QUE TOCA: solo FechaVencimiento de empenos ACTIVOS (Vigente / Pendiente / Vencido,
   no borrados, no retirados, sin fecha de retiro). Opcional (@NORMALIZAR_RESIDUOS = 1):
   Pagado = total en las cuotas de empenos activos con residuo (saldo entre 0 y 1 colon).
   No toca pagos. El Estado lo vuelve a calcular la revision automatica al iniciar.

   COMO USARLO
     Paso 1  Respaldar la base. No es opcional.
     Paso 2  Instalar PRIMERO la version 2.5.26.
     Paso 3  Ajustar @InicioVersionNueva a la fecha en que ese local empezo a usar la
             version nueva. Correr el script tal cual: muestra el diagnostico y hace el
             cambio dentro de una transaccion que REVIERTE (simulacro).
     Paso 4  Revisar la lista con el local. Si hay que excluir algun empeno, agregarlo
             en #excluir (abajo). Para aplicar: @APLICAR = 1 y correr de nuevo; termina
             en COMMIT y deja una fila en Bitacoras por cambio.
   ===================================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @APLICAR             bit  = 0;             -- 0 = simulacro (ROLLBACK). 1 = aplica (COMMIT).
DECLARE @INCLUIR_REVISAR     bit  = 0;             -- 1 = tambien corrige los marcados REVISAR MANUALMENTE.
DECLARE @NORMALIZAR_RESIDUOS bit  = 0;             -- 1 = Pagado = total en cuotas con residuo < 1 colon.
DECLARE @InicioVersionNueva  date = '2026-07-01';  -- fecha en que el local empezo con la version nueva.

-- Empenos que el local decide NO tocar (uno por fila).
IF OBJECT_ID('tempdb..#excluir') IS NOT NULL DROP TABLE #excluir;
CREATE TABLE #excluir (EmpenoId int PRIMARY KEY);
-- INSERT INTO #excluir VALUES (1234), (5678);

-- ---------------------------------------------------------------------------------
-- Calculo. Se materializa UNA vez: el diagnostico y la actualizacion leen de aqui.
-- ---------------------------------------------------------------------------------
IF OBJECT_ID('tempdb..#venc') IS NOT NULL DROP TABLE #venc;

DECLARE @mesesConfig int = (SELECT TOP 1 Meses FROM Configuracions ORDER BY ConfiguracionId);
IF @mesesConfig IS NULL OR @mesesConfig <= 0 SET @mesesConfig = 3;

;WITH activos AS (
    SELECT e.EmpenoId, e.Fecha, e.FechaVencimiento, e.Estado,
           CASE WHEN p.Meses > 0 THEN p.Meses ELSE @mesesConfig END AS Plazo
    FROM Empenoes e
    LEFT JOIN Interes p ON p.InteresId = e.InteresId
    WHERE e.IsDelete = 0
      AND e.Estado IN (0, 1, 2)                 -- Vigente, Pendiente, Vencido
      AND e.Retirado = 0 AND e.RetiradoAdministrador = 0
      AND e.FechaRetiro IS NULL AND e.FechaRetiroAdministrador IS NULL
),
pagadas AS (
    SELECT i.EmpenoId, MAX(DATEDIFF(month, a.Fecha, i.FechaVencimiento)) AS kPagado
    FROM Intereses i
    JOIN activos a ON a.EmpenoId = i.EmpenoId
    WHERE i.Pagado > 0
      AND (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado < 1
    GROUP BY i.EmpenoId
),
prorroga AS (
    SELECT pr.EmpenoId, DATEADD(day, pr.DiasProrroga, CAST(pr.Fecha AS date)) AS Otorgado
    FROM Prorrogas pr
    WHERE pr.DiasProrroga > 0
      AND pr.ProrrogaId = (SELECT MAX(x.ProrrogaId) FROM Prorrogas x WHERE x.EmpenoId = pr.EmpenoId)
),
calc AS (
    SELECT a.EmpenoId, a.Fecha, a.FechaVencimiento, a.Estado, a.Plazo,
           CASE WHEN ISNULL(pg.kPagado, 0) < 0 THEN 0 ELSE ISNULL(pg.kPagado, 0) END AS k,
           pr.Otorgado
    FROM activos a
    LEFT JOIN pagadas pg ON pg.EmpenoId = a.EmpenoId
    LEFT JOIN prorroga pr ON pr.EmpenoId = a.EmpenoId
)
SELECT c.EmpenoId, c.Fecha, CAST(c.FechaVencimiento AS date) AS VenceActual, c.k AS UltimaCuotaPagada_Mes,
       c.Plazo, c.Otorgado AS ProrrogaHasta,
       CASE WHEN c.Otorgado > DATEADD(month, c.k + c.Plazo, CAST(c.Fecha AS date))
            THEN c.Otorgado
            ELSE DATEADD(month, c.k + c.Plazo, CAST(c.Fecha AS date)) END AS VenceCalculado,
       c.Estado,
       CAST(NULL AS varchar(30)) AS Patron,
       CAST(0 AS bit) AS Revisar
INTO #venc
FROM calc c;

UPDATE #venc
   SET Patron = CASE WHEN VenceActual = VenceCalculado THEN NULL
                     WHEN ABS(DATEDIFF(day, VenceActual, VenceCalculado)) <= 3 THEN 'Dia de corte 29/30/31'
                     WHEN VenceActual < VenceCalculado THEN 'Corto (tipo C1)'
                     ELSE 'Largo (C2 o editado a mano)' END;
UPDATE #venc
   SET Revisar = 1
 WHERE Patron = 'Largo (C2 o editado a mano)'
    OR (Patron = 'Corto (tipo C1)' AND CAST(Fecha AS date) < @InicioVersionNueva);

-- ---------------------------------------------------------------------------------
-- PARTE A - DIAGNOSTICO DE VENCIMIENTOS (solo lectura)
-- ---------------------------------------------------------------------------------
SELECT COUNT(*)                                                    AS Activos,
       SUM(CASE WHEN Patron IS NULL THEN 1 ELSE 0 END)             AS YaCorrectos,
       SUM(CASE WHEN VenceActual < VenceCalculado THEN 1 ELSE 0 END) AS Alargan,
       SUM(CASE WHEN VenceActual > VenceCalculado THEN 1 ELSE 0 END) AS Acortan,
       SUM(CASE WHEN Revisar = 1 THEN 1 ELSE 0 END)                AS RevisarManualmente
FROM #venc;

SELECT v.EmpenoId, v.Fecha, v.VenceActual, v.VenceCalculado,
       DATEDIFF(day, v.VenceActual, v.VenceCalculado)   AS DiferenciaDias,
       DATEDIFF(month, v.VenceActual, v.VenceCalculado) AS DiferenciaMeses,
       CASE v.Estado WHEN 0 THEN 'Vigente' WHEN 1 THEN 'Pendiente' WHEN 2 THEN 'Vencido' END AS Estado,
       v.Patron,
       CASE WHEN x.EmpenoId IS NOT NULL THEN 'EXCLUIDO por el local'
            WHEN v.Revisar = 1 THEN 'REVISAR MANUALMENTE' ELSE '' END AS Accion,
       v.UltimaCuotaPagada_Mes, v.Plazo, v.ProrrogaHasta
FROM #venc v
LEFT JOIN #excluir x ON x.EmpenoId = v.EmpenoId
WHERE v.Patron IS NOT NULL
ORDER BY v.Revisar DESC, ABS(DATEDIFF(day, v.VenceActual, v.VenceCalculado)) DESC, v.EmpenoId;

-- ---------------------------------------------------------------------------------
-- PARTE B - DIAGNOSTICO DE CUOTAS CON RESIDUO (saldo entre 0 y 1 colon) (solo lectura)
-- v2.5.26 ya las trata como pagadas; normalizarlas es opcional y solo cosmetico.
-- ---------------------------------------------------------------------------------
SELECT i.InteresesId, i.EmpenoId, i.FechaVencimiento,
       (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) AS Total, i.Pagado,
       (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado AS Saldo,
       CASE e.Estado WHEN 0 THEN 'Vigente' WHEN 1 THEN 'Pendiente' WHEN 2 THEN 'Vencido' WHEN 3 THEN 'Anulado'
                     WHEN 4 THEN 'Cancelado' WHEN 5 THEN 'Retirado' END AS EstadoEmpeno,
       CASE WHEN v.EmpenoId IS NOT NULL THEN 'Si' ELSE 'No' END AS EmpenoActivo
FROM Intereses i
JOIN Empenoes e ON e.EmpenoId = i.EmpenoId
LEFT JOIN #venc v ON v.EmpenoId = i.EmpenoId
WHERE (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado > 0
  AND (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado < 1
ORDER BY EmpenoActivo DESC, i.EmpenoId, i.FechaVencimiento;

-- ---------------------------------------------------------------------------------
-- PARTE C - ACTUALIZACION (simulacro con @APLICAR = 0; aplica con @APLICAR = 1)
-- ---------------------------------------------------------------------------------
BEGIN TRANSACTION;

    IF OBJECT_ID('tempdb..#aplicar') IS NOT NULL DROP TABLE #aplicar;
    SELECT v.EmpenoId, v.VenceActual, v.VenceCalculado
    INTO #aplicar
    FROM #venc v
    WHERE v.Patron IS NOT NULL
      AND (v.Revisar = 0 OR @INCLUIR_REVISAR = 1)
      AND NOT EXISTS (SELECT 1 FROM #excluir x WHERE x.EmpenoId = v.EmpenoId);

    INSERT INTO Bitacoras (Fecha, Error, Valor, Mensaje, EmpleadoId, Usuario)
    SELECT GETDATE(), 0,
           '{"Modulo":"Empenos","Accion":"Recalcular vencimiento","Valor":"#' + CAST(a.EmpenoId AS varchar(12))
             + ' Vence ' + CONVERT(varchar(10), a.VenceActual, 103)
             + ' -> ' + CONVERT(varchar(10), a.VenceCalculado, 103) + '"}',
           'RECALCULAR-VENCIMIENTOS-V2.5.26', NULL, 'script'
    FROM #aplicar a;

    UPDATE e
       SET e.FechaVencimiento = a.VenceCalculado
    FROM Empenoes e
    JOIN #aplicar a ON a.EmpenoId = e.EmpenoId;

    SELECT @@ROWCOUNT AS EmpenosActualizados;

    IF @NORMALIZAR_RESIDUOS = 1
    BEGIN
        INSERT INTO Bitacoras (Fecha, Error, Valor, Mensaje, EmpleadoId, Usuario)
        SELECT GETDATE(), 0,
               '{"Modulo":"Intereses","Accion":"Normalizar residuo","Valor":"cuota ' + CAST(i.InteresesId AS varchar(12))
                 + ' del #' + CAST(i.EmpenoId AS varchar(12)) + ' Pagado ' + CONVERT(varchar(40), i.Pagado, 3)
                 + ' -> ' + CONVERT(varchar(40), i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0), 3) + '"}',
               'RECALCULAR-VENCIMIENTOS-V2.5.26', NULL, 'script'
        FROM Intereses i
        JOIN #venc v ON v.EmpenoId = i.EmpenoId
        WHERE (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado > 0
          AND (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado < 1;

        UPDATE i
           SET i.Pagado = i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)
        FROM Intereses i
        JOIN #venc v ON v.EmpenoId = i.EmpenoId          -- solo empenos activos
        WHERE (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado > 0
          AND (i.Monto + ISNULL(i.MontoBodega, 0) + ISNULL(i.MontoAvaluo, 0)) - i.Pagado < 1;

        SELECT @@ROWCOUNT AS CuotasNormalizadas;
    END

    -- Verificacion: despues del UPDATE, lo aplicado debe coincidir con lo calculado.
    SELECT COUNT(*) AS QuedanDistintosDeLoAplicado
    FROM Empenoes e JOIN #aplicar a ON a.EmpenoId = e.EmpenoId
    WHERE CAST(e.FechaVencimiento AS date) <> a.VenceCalculado;

    DROP TABLE #aplicar;

IF @APLICAR = 1
BEGIN
    COMMIT TRANSACTION;
    SELECT 'APLICADO (COMMIT)' AS Resultado;
END
ELSE
BEGIN
    ROLLBACK TRANSACTION;
    SELECT 'SIMULACRO: nada se guardo (ROLLBACK). Cambiar @APLICAR a 1 para aplicar.' AS Resultado;
END

DROP TABLE #venc;
DROP TABLE #excluir;
