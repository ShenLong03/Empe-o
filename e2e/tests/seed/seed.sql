-- Datos de escenario para la suite e2e. Se corre SOLO contra EmpenoE2E, recién restaurada de C:\Backup\empeno.bak.
-- Todas las fechas son relativas al día de la corrida (@hoy). Empeños de prueba: 990001-990099.
-- Plan 11 = "4.51%" (interés 4,51 %, avalúo 1,69 % solo 1ª cuota, bodegaje 3,8 %). Estado: 0 Vigente, 1 Pendiente,
-- 2 Vencido, 3 Anulado, 4 Cancelado, 5 Retirado. TipoPago: 0 Interés, 1 Principal.
SET NOCOUNT ON;
IF DB_NAME() <> 'EmpenoE2E' BEGIN RAISERROR('seed.sql solo corre en EmpenoE2E', 16, 1); RETURN; END;

DECLARE @hoy datetime = CAST(CAST(GETDATE() AS date) AS datetime);
DECLARE @cli int, @cliC3 int, @cliVen int;

INSERT INTO Clientes (Identificacion,Nombre,Telefono,Correo,Direccion,Comentario,Fecha,Activo,IsDelete)
VALUES ('909990001','E2E CLIENTE PRUEBA','88880001','','','e2e',@hoy,1,0);
SET @cli = SCOPE_IDENTITY();
INSERT INTO Clientes (Identificacion,Nombre,Telefono,Correo,Direccion,Comentario,Fecha,Activo,IsDelete)
VALUES ('909990002','E2E NOMBRE MAL ESCRITO','88880002','','','e2e',@hoy,1,0);
SET @cliC3 = SCOPE_IDENTITY();
INSERT INTO Clientes (Identificacion,Nombre,Telefono,Correo,Direccion,Comentario,Fecha,Activo,IsDelete)
VALUES ('909990003','E2E VENCIDO BUSQUEDA','88880003','','','e2e',@hoy,1,0);
SET @cliVen = SCOPE_IDENTITY();

DECLARE @f1 datetime = DATEADD(hour,10,DATEADD(month,-1,@hoy));                 -- corte HOY
DECLARE @f2 datetime = DATEADD(hour,10,DATEADD(day,-1,DATEADD(month,-1,@hoy)));  -- corte AYER
DECLARE @f5 datetime = DATEADD(hour,10,DATEADD(month,-2,@hoy));                  -- dos meses
DECLARE @f7 datetime = DATEADD(hour,10,DATEADD(day,-15,@hoy));                   -- 15 días, cuota pagada por adelantado
DECLARE @f21 datetime = DATEADD(hour,10,DATEADD(month,-4,@hoy));                 -- vencido hace 1 mes

INSERT INTO Empenoes (EmpenoId,ClienteId,EmpleadoId,EditorId,Fecha,EsOro,Monto,MontoPendiente,InteresId,Descripcion,Comentario,Estado,FechaVencimiento,FechaRetiro,FechaRetiroAdministrador,Retirado,RetiradoAdministrador,Prorroga,IsDelete,MontoAvaluo) VALUES
 (990001,@cli,5,5,@f1,0,100000,100000,11,'E2E D1 corte hoy','',0,DATEADD(month,3,CAST(@f1 AS date)),NULL,NULL,0,0,0,0,0),
 (990002,@cli,5,5,@f2,0,100000,100000,11,'E2E D1 corte ayer','',0,DATEADD(month,3,CAST(@f2 AS date)),NULL,NULL,0,0,0,0,0),
 (990003,@cli,5,5,@f1,0,100000,100000,11,'E2E C1 ancla y anular','',0,DATEADD(month,3,CAST(@f1 AS date)),NULL,NULL,0,0,0,0,0),
 (990004,@cli,5,5,@f1,0,100000,100000,11,'E2E C2 vence editado','',0,DATEADD(day,7,DATEADD(month,3,CAST(@f1 AS date))),NULL,NULL,0,0,0,0,0),
 (990005,@cli,5,5,@f5,0,100000,100000,11,'E2E C2 cuota residuo','',0,DATEADD(month,3,CAST(@f5 AS date)),NULL,NULL,0,0,0,0,0),
 (990006,@cli,5,5,@f1,0,100000,100000,11,'E2E D8 cancelar con interes','',0,DATEADD(month,3,CAST(@f1 AS date)),NULL,NULL,0,0,0,0,0),
 (990007,@cli,5,5,@f7,0,60000,60000,11,'E2E D8 cancelar sin interes','',0,DATEADD(month,3,CAST(@f7 AS date)),NULL,NULL,0,0,0,0,0),
 (990011,@cliVen,5,5,DATEADD(month,-6,@hoy),0,50000,50000,11,'E2E D4 retirado','',5,DATEADD(day,-90,@hoy),DATEADD(day,-60,@hoy),NULL,1,0,0,0,0),
 (990012,@cliVen,5,5,DATEADD(month,-6,@hoy),0,50000,0,11,'E2E D4 cancelado','',4,DATEADD(day,-90,@hoy),DATEADD(day,-60,@hoy),NULL,1,0,0,0,0),
 (990013,@cliVen,5,5,DATEADD(month,-6,@hoy),0,50000,0,11,'E2E D4 saldo cero','',2,DATEADD(day,-90,@hoy),NULL,NULL,0,0,0,0,0),
 (990014,@cliVen,5,5,DATEADD(day,-20,DATEADD(month,-3,@hoy)),0,50000,50000,11,'E2E D4 vencido real','',2,DATEADD(day,-20,@hoy),NULL,NULL,0,0,0,0,0),
 (990021,@cli,5,5,@f21,0,80000,80000,11,'E2E D2 sacar y reintegrar','',2,DATEADD(month,3,CAST(@f21 AS date)),NULL,NULL,0,0,0,0,0);

-- Cuotas: 1ª con avalúo. Las demás las genera la app (barrido al entrar / ReviewEmpeño al abrir).
INSERT INTO Intereses (EmpenoId,FechaCreacion,FechaVencimiento,Monto,Pagado,PagoId,MontoBodega,MontoAvaluo) VALUES
 (990001,@f1,DATEADD(month,1,CAST(@f1 AS date)),4510,0,NULL,3800,1690),
 (990002,@f2,DATEADD(month,1,CAST(@f2 AS date)),4510,0,NULL,3800,1690),
 (990003,@f1,DATEADD(month,1,CAST(@f1 AS date)),4510,0,NULL,3800,1690),
 (990004,@f1,DATEADD(month,1,CAST(@f1 AS date)),4510,0,NULL,3800,1690),
 -- 990005: la 1ª quedó con residuo de céntimos (< ₡1); la 2ª vence hoy.
 (990005,@f5,DATEADD(month,1,CAST(@f5 AS date)),4510,9999.6,NULL,3800,1690),
 (990005,DATEADD(day,1,DATEADD(month,1,@f5)),DATEADD(month,2,CAST(@f5 AS date)),4510,0,NULL,3800,0),
 (990006,@f1,DATEADD(month,1,CAST(@f1 AS date)),4510,0,NULL,3800,1690),
 -- 990007: cuota pagada completa por adelantado (sin interés pendiente al cancelar).
 (990007,@f7,DATEADD(month,1,CAST(@f7 AS date)),2706,6000,NULL,2280,1014),
 (990014,DATEADD(day,-20,DATEADD(month,-3,@hoy)),DATEADD(day,-20,DATEADD(month,-2,@hoy)),2255,0,NULL,1900,845),
 (990021,@f21,DATEADD(month,1,CAST(@f21 AS date)),3608,8000,NULL,3040,1352),
 (990021,DATEADD(day,1,DATEADD(month,1,@f21)),DATEADD(month,2,CAST(@f21 AS date)),3608,0,NULL,3040,0);

INSERT INTO Pagoes (Consecutivo,Fecha,EmpenoId,TipoPago,Monto,EmpleadoId,Comentario,MontoAvaluo,MontoBodega) VALUES
 (NULL,DATEADD(hour,11,@f7),990007,0,2706,5,'E2E pago adelantado',1014,2280),
 (NULL,DATEADD(hour,11,DATEADD(month,1,@f21)),990021,0,3608,5,'E2E',1352,3040);

SELECT e.EmpenoId, e.Estado, CONVERT(varchar(10),e.Fecha,103) fecha, CONVERT(varchar(10),e.FechaVencimiento,103) vence, e.MontoPendiente,
       (SELECT COUNT(*) FROM Intereses i WHERE i.EmpenoId=e.EmpenoId) cuotas
FROM Empenoes e WHERE e.EmpenoId BETWEEN 990001 AND 990099 ORDER BY e.EmpenoId;
