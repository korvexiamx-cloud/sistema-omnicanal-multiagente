-- El 2FA se pide en cada inicio de sesión: invalida los «dispositivos de confianza» ya guardados
-- (Better Auth los registra en `verification` con el prefijo trust-device-).
DELETE FROM "verification" WHERE "identifier" LIKE 'trust-device-%';
