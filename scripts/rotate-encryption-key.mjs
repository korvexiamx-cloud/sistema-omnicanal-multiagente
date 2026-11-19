/**
 * Rotar ENCRYPTION_KEY: descifra cada secreto guardado con la llave vieja y
 * lo vuelve a cifrar con la llave nueva, en las 12 tablas que hoy guardan
 * columnas *_cipher/*_iv/*_tag (ver docs/rotacion-secretos.md).
 *
 * Por defecto corre en modo DRY RUN: no escribe nada, solo verifica que cada
 * fila descifra correctamente con la llave vieja y cuenta cuántas se
 * migrarían. Pasa --apply para que sí escriba (dentro de una transacción:
 * si algo falla a la mitad, no queda nada a medias).
 *
 * Uso (bash):
 *   OLD_ENCRYPTION_KEY='...' NEW_ENCRYPTION_KEY='...' DATABASE_URL='...' \
 *     node scripts/rotate-encryption-key.mjs [--apply]
 *
 * Uso (PowerShell):
 *   $env:OLD_ENCRYPTION_KEY='...'; $env:NEW_ENCRYPTION_KEY='...'; $env:DATABASE_URL='...';
 *   node scripts/rotate-encryption-key.mjs
 *   node scripts/rotate-encryption-key.mjs --apply
 *
 * No toca ENCRYPTION_KEY de la instancia — eso lo cambias tú en Coolify
 * DESPUÉS de que este script confirme éxito. Ver docs/rotacion-secretos.md.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import postgres from "postgres";

const APPLY = process.argv.includes("--apply");

const oldKeyRaw = process.env.OLD_ENCRYPTION_KEY;
const newKeyRaw = process.env.NEW_ENCRYPTION_KEY;
const databaseUrl = process.env.DATABASE_URL;

if (!oldKeyRaw || !newKeyRaw || !databaseUrl) {
  console.error(
    "Faltan variables. Necesitas OLD_ENCRYPTION_KEY, NEW_ENCRYPTION_KEY y DATABASE_URL.\n" +
      "Ver docs/rotacion-secretos.md para el procedimiento completo."
  );
  process.exit(1);
}

function toKey(base64, label) {
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) {
    console.error(`${label} debe ser 32 bytes en base64 (44 caracteres).`);
    process.exit(1);
  }
  return key;
}

const oldKey = toKey(oldKeyRaw, "OLD_ENCRYPTION_KEY");
const newKey = toKey(newKeyRaw, "NEW_ENCRYPTION_KEY");

if (oldKey.equals(newKey)) {
  console.error("OLD_ENCRYPTION_KEY y NEW_ENCRYPTION_KEY son iguales — nada que rotar.");
  process.exit(1);
}

function decryptWith(key, cipherB64, ivB64, tagB64) {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

function encryptWith(key, plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return {
    cipher: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

/**
 * Cada entrada: tabla, columna que identifica la fila (para el UPDATE), y
 * uno o más grupos de columnas cifradas (prefijo de cada *_cipher/*_iv/*_tag).
 * Mantener en sync con src/lib/db/schema.ts — si agregas una tabla nueva con
 * columnas *_cipher, agrégala aquí también.
 */
const TARGETS = [
  { table: "meta_credentials", idColumn: "id", groups: ["token"] },
  { table: "platform_setting", idColumn: "key", groups: ["value"] },
  { table: "instagram_credentials", idColumn: "id", groups: ["token"] },
  { table: "messenger_credentials", idColumn: "id", groups: ["token"] },
  { table: "telegram_credentials", idColumn: "id", groups: ["bot_token"] },
  { table: "kb_nocodb_source", idColumn: "id", groups: ["api_token"] },
  {
    table: "stripe_credentials",
    idColumn: "id",
    groups: ["secret_key", "webhook_secret"],
    optionalGroups: ["webhook_secret"], // webhook_secret_cipher puede ser NULL
  },
  { table: "ai_credentials", idColumn: "id", groups: ["api_key"] },
  { table: "audio_credentials", idColumn: "id", groups: ["api_key"] },
];

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });

let totalRows = 0;
let totalGroups = 0;
const errors = [];

async function run() {
  console.log(APPLY ? "Modo: APLICAR (escribe en la base)\n" : "Modo: DRY RUN (no escribe nada)\n");

  await sql.begin(async (tx) => {
    for (const target of TARGETS) {
      const cols = ["id", target.idColumn, ...target.groups.flatMap((g) => [
        `${g}_cipher`,
        `${g}_iv`,
        `${g}_tag`,
      ])];
      const uniqueCols = [...new Set(cols)];
      const rows = await tx.unsafe(
        `SELECT ${uniqueCols.map((c) => `"${c}"`).join(", ")} FROM "${target.table}"`
      );

      let rowsTouched = 0;

      for (const row of rows) {
        const updates = {};
        let rowHadValue = false;

        for (const group of target.groups) {
          const cipherVal = row[`${group}_cipher`];
          const ivVal = row[`${group}_iv`];
          const tagVal = row[`${group}_tag`];

          const isOptional = target.optionalGroups?.includes(group);
          if (cipherVal == null || ivVal == null || tagVal == null) {
            if (isOptional) continue; // fila sin este secreto opcional, se salta
            errors.push(`${target.table}.${row[target.idColumn]}: falta ${group}_* (no opcional)`);
            continue;
          }

          rowHadValue = true;
          let plain;
          try {
            plain = decryptWith(oldKey, cipherVal, ivVal, tagVal);
          } catch (err) {
            errors.push(
              `${target.table}.${row[target.idColumn]}: no descifró con OLD_ENCRYPTION_KEY (${err.message}) — ¿ya estaba rotado, o la llave vieja no es la correcta?`
            );
            continue;
          }

          const reEncrypted = encryptWith(newKey, plain);
          updates[`${group}_cipher`] = reEncrypted.cipher;
          updates[`${group}_iv`] = reEncrypted.iv;
          updates[`${group}_tag`] = reEncrypted.tag;
          totalGroups++;
        }

        if (Object.keys(updates).length === 0) continue;
        rowsTouched++;

        if (APPLY) {
          const setClause = Object.keys(updates)
            .map((col, i) => `"${col}" = $${i + 2}`)
            .join(", ");
          await tx.unsafe(
            `UPDATE "${target.table}" SET ${setClause} WHERE "id" = $1`,
            [row.id, ...Object.values(updates)]
          );
        }

        void rowHadValue;
      }

      if (rowsTouched > 0 || rows.length > 0) {
        console.log(`${target.table}: ${rowsTouched}/${rows.length} fila(s) ${APPLY ? "migradas" : "verificadas"}`);
      }
      totalRows += rowsTouched;
    }

    if (errors.length > 0 && APPLY) {
      // Con errores, no confirmamos la transacción: mejor cero filas migradas
      // que una migración parcial con secretos ilegibles.
      throw new Error("Se encontraron errores — se revierte la transacción (ver detalle abajo).");
    }
  }).catch((err) => {
    if (errors.length === 0) throw err;
  });

  console.log(`\nTotal: ${totalRows} fila(s), ${totalGroups} secreto(s) individuales.`);

  if (errors.length > 0) {
    console.log(`\n${errors.length} error(es):`);
    for (const e of errors) console.log(`  - ${e}`);
    if (APPLY) {
      console.log("\nLa transacción se revirtió. NO se cambió nada en la base. Corrige el error y vuelve a correr.");
    }
    process.exitCode = 1;
  } else if (!APPLY) {
    console.log("\nDry run limpio: todas las filas descifraron bien con la llave vieja.");
    console.log("Corre de nuevo con --apply para escribir el re-cifrado con la llave nueva.");
  } else {
    console.log("\nMigración aplicada. Ahora sí puedes actualizar ENCRYPTION_KEY en Coolify y redesplegar.");
  }

  await sql.end();
}

run().catch(async (err) => {
  console.error("\nError inesperado:", err);
  await sql.end();
  process.exit(1);
});
