import type { RegionalLocale } from "../schema.ts";

export default {
  // common
  "common.tab.speakers": "Parlantes",
  "common.guard.no_player": "Ningún parlante seleccionado",
  "common.guard.missing": "No se encontró {name}",
  "common.error.no_config_entry": "No se encontró Music Assistant. Configura config_entry_id en la tarjeta.",
  "common.error.no_queue": "Este parlante no tiene una cola activa de Music Assistant.",
  "common.error.not_found": "Music Assistant no encontró este elemento.",
  "common.error.unavailable": "El parlante no está disponible.",
  "common.error.invalid": "Home Assistant rechazó la solicitud.",
  "common.error.connection": "Se perdió la conexión a Home Assistant.",
  "common.error.timeout": "Music Assistant no respondió a tiempo.",
  "common.favorite.added": "Agregado a favoritos",
  "common.action.add": "Agregar a la cola",
  "common.action.replace": "Reemplazar la cola",
  "common.notify.add": "Agregado a la cola: {name}",
  "common.notify.replace": "Cola reemplazada por: {name}",
  "common.label.no_players": "No se encontraron parlantes de Music Assistant",

  // audiobooks
  "audiobooks.status.partial": "No se pudieron cargar algunos audiolibros",
  "audiobooks.empty.text": "Aquí aparecen los audiolibros que agregues a tu biblioteca en Music Assistant. Puedes buscar audiolibros en tus proveedores.",
  "audiobooks.error.title": "No se pudieron cargar los audiolibros",

  // discover
  "discover.status.partial": "No se pudieron cargar algunas filas",
  "discover.row.favorite_radio": "Estaciones favoritas",
  "discover.empty.text": "Las sugerencias se basan en tu biblioteca de Music Assistant. Agrega álbumes, artistas o playlists, o escucha algo de música.",
  "discover.error.title": "No se pudieron cargar las sugerencias",
  "discover.shelf.error": "No se pudo cargar.",
  "discover.shelf.more.error": "No se pudo cargar más: {message}",

  // editor
  "editor.label.entity": "Parlante preferido",
  "editor.label.players": "Parlantes",
  "editor.helper.entity": "Se selecciona al abrir la tarjeta. Si se deja vacío, se elige un parlante que esté reproduciendo o, si no hay ninguno, el primero disponible.",
  "editor.helper.players": "Parlantes que ofrece la tarjeta, en este orden (arrastra para reordenar). Si se deja vacío, aparecen todos los parlantes de Music Assistant.",
  "editor.helper.home_path": "Destino del enlace: una ruta como / o /lovelace/0, o una URL completa. Vacía el campo para ocultarlo. En modo kiosco sin barra lateral, mantenlo visible.",
  "editor.helper.advanced": "No suele hacer falta. La tarjeta encuentra Music Assistant a partir de los dispositivos de sus parlantes. Elige una instancia aquí solo si falla la detección, por ejemplo, si hay varias instancias de Music Assistant.",
  "editor.helper.panel_height": "Altura cuando el tablero no la fija (vista de mosaico o secciones con rows: auto). Usa una longitud CSS como 800px o 80vh. Si se deja vacío, la altura depende del ancho (en móvil, aproximadamente el doble del ancho; en formato amplio, 16:10) y no supera el espacio de la ventana bajo la barra de herramientas. Las vistas de panel y las secciones con un número fijo de filas definen su propia altura.",
  "editor.form.unavailable": "No se pudo cargar el formulario de Home Assistant. Modifica la tarjeta en el editor de código.",

  // favorites
  "favorites.status.partial": "No se pudieron cargar algunos favoritos",
  "favorites.empty.text": "En Music Assistant, toca el corazón de las pistas, álbumes, artistas, playlists o estaciones. El corazón de la barra de reproducción agrega a favoritos la pista que está sonando.",
  "favorites.error.title": "No se pudieron cargar los favoritos",
  "favorites.error.group": "No se pudo cargar.",

  // library
  "library.sort.timestamp_added_desc": "Agregados hace poco",
  "library.more.error": "No se pudo cargar más: {message}",
  "library.error.title": "No se pudo cargar la biblioteca",
  "library.detail.no_items": "No se encontró nada para {name}.",
  "library.detail.error_title": "No se pudo cargar {name}",
  "library.detail.no_player": "No hay ningún parlante de Music Assistant disponible para cargar esta vista.",
  "library.detail.search_only": "No se pudieron cargar todos los álbumes. Se muestran los resultados de búsqueda.",

  // now-playing-full
  "now-playing-full.no_player.title": "Ningún parlante seleccionado",
  "now-playing-full.no_player.text": "Elige un parlante con el botón de parlantes.",
  "now-playing-full.unavailable.text": "Usa el botón de parlantes para elegir otro.",
  "now-playing-full.favorite": "Agregar a favoritos",
  "now-playing-full.speakers": "Elegir parlante, seleccionado: {name}",
  "now-playing-full.speakers.none": "Elegir parlante",

  // panel
  "panel.speakers.title": "Parlantes",
  "panel.speakers.close": "Cerrar el panel de parlantes",

  // player-bar
  "player-bar.none.title": "Ningún parlante elegido",
  "player-bar.none.text": "Elige un parlante a la derecha.",
  "player-bar.unavailable.text": "Elige otro parlante a la derecha.",

  // queue
  "queue.no_player.title": "Ningún parlante seleccionado",
  "queue.no_player.text": "Elige un parlante para ver su cola.",
  "queue.empty.text": "Busca música y agrégala a la cola.",
  "queue.error.title": "No se pudo cargar la cola",

  // radio
  "radio.refresh": "Actualizar estaciones",
  "radio.loading": "Cargando estaciones",
  "radio.row.mine": "Mis estaciones",
  "radio.mine.empty": "Aquí aparecen las estaciones que agregues a tu biblioteca en Music Assistant.",
  "radio.search.label": "Buscar estaciones",
  "radio.search.placeholder": "Buscar estaciones",
  "radio.search.results": "Estaciones para «{query}»",
  "radio.search.loading": "Buscando estaciones",
  "radio.search.empty": "No se encontraron estaciones para «{query}».",
  "radio.search.error": "No se pudo completar la búsqueda.",
  "radio.search.count.one": "{count} estación encontrada",
  "radio.search.count.other": "{count} estaciones encontradas",
  "radio.count.one": "{count} estación",
  "radio.count.other": "{count} estaciones",
  "radio.status.partial": "No se pudieron cargar algunas estaciones",
  "radio.empty.title": "Aún no hay estaciones",
  "radio.empty.text": "Busca una estación arriba. Aquí aparecen las que agregues a tu biblioteca en Music Assistant.",
  "radio.error.title": "No se pudieron cargar las estaciones",
  "radio.search.count.many": "{count} estaciones encontradas",
  "radio.count.many": "{count} estaciones",

  // search
  "search.no_results.library_text": "Solo se buscó en tu biblioteca.",
  "search.error.no_config_entry.text": "La tarjeta no encuentra la integración de Music Assistant. Agrega config_entry_id a la configuración de la tarjeta.",

  // speakers
  "speakers.list.label": "Parlantes de Music Assistant",
  "speakers.loading": "Cargando parlantes…",
  "speakers.empty.text": "Revisa la integración de Music Assistant o la lista de parlantes de la tarjeta.",
  "speakers.sync.unsupported": "{name} no puede agrupar parlantes.",
} satisfies RegionalLocale;
