/**
 * Sugerencias para los campos de tipo `place` (destino, origen, ciudad, cobertura…): países y ciudades frecuentes de
 * Latinoamérica y del mundo. Es una lista LOCAL que alimenta un `<datalist>`: no hay mapas ni servicios externos
 * (soberanía de datos) y se puede escribir cualquier otro lugar. Vive aquí, en un registro de datos, y no en la
 * lógica del producto.
 */
export const PLACE_COUNTRIES = [
  "México", "Estados Unidos", "Canadá", "Guatemala", "Belice", "Honduras", "El Salvador", "Nicaragua", "Costa Rica",
  "Panamá", "Cuba", "República Dominicana", "Puerto Rico", "Jamaica", "Colombia", "Venezuela", "Ecuador", "Perú",
  "Bolivia", "Chile", "Argentina", "Uruguay", "Paraguay", "Brasil", "España", "Portugal", "Francia", "Italia",
  "Alemania", "Reino Unido", "Países Bajos", "Suiza", "Grecia", "Turquía", "Egipto", "Marruecos", "Emiratos Árabes Unidos",
  "Japón", "China", "Corea del Sur", "Tailandia", "India", "Australia", "Nueva Zelanda",
] as const;

export const PLACE_CITIES = [
  "Ciudad de México", "Guadalajara", "Monterrey", "Puebla", "Querétaro", "Mérida", "Cancún", "Playa del Carmen",
  "Tulum", "Los Cabos", "Puerto Vallarta", "Mazatlán", "Acapulco", "Oaxaca", "Tijuana", "León", "San Luis Potosí",
  "Veracruz", "Chihuahua", "Hermosillo", "Morelia", "Toluca", "Cuernavaca", "Aguascalientes", "Guanajuato",
  "Los Ángeles", "Nueva York", "Miami", "Las Vegas", "Orlando", "Houston", "Chicago", "San Antonio", "Dallas",
  "Toronto", "Vancouver", "Ciudad de Guatemala", "San Salvador", "Tegucigalpa", "Managua", "San José", "Ciudad de Panamá",
  "La Habana", "Punta Cana", "Santo Domingo", "San Juan", "Bogotá", "Medellín", "Cartagena", "Cali", "Caracas",
  "Quito", "Guayaquil", "Lima", "Cusco", "Santiago de Chile", "Valparaíso", "Buenos Aires", "Córdoba", "Mendoza",
  "Bariloche", "Montevideo", "Asunción", "La Paz", "Santa Cruz de la Sierra", "Río de Janeiro", "São Paulo",
  "Madrid", "Barcelona", "Sevilla", "Lisboa", "París", "Roma", "Venecia", "Florencia", "Berlín", "Londres",
  "Ámsterdam", "Zúrich", "Atenas", "Estambul", "El Cairo", "Dubái", "Tokio", "Kioto", "Seúl", "Bangkok",
  "Nueva Delhi", "Sídney",
] as const;

/** Lista única (países primero) para el `<datalist>` de los campos `place`. */
export const PLACE_SUGGESTIONS: readonly string[] = [...PLACE_COUNTRIES, ...PLACE_CITIES];
