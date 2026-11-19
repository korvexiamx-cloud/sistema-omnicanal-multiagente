-- Zernio se retira: Messenger e Instagram hablan directo con la Graph API de Meta. Las conexiones guardadas con
-- llave de Zernio ya no pueden enviar ni recibir, asi que se eliminan y el negocio vuelve a conectar su pagina/cuenta.
-- Reversa manual: ninguna (las llaves de Zernio no sirven sin el servicio).
DELETE FROM "messenger_credentials" WHERE "source" = 'zernio';
DELETE FROM "instagram_credentials" WHERE "source" = 'zernio';
