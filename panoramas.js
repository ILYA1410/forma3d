const assets = import.meta.glob('./src/panoramas/*.webp', { eager: true, query: '?url', import: 'default' })

function polyHaven(id, name, author, height) {
  return { id, name, author: author + ' · Poly Haven · CC0', height, source: 'https://polyhaven.com/a/' + id }
}

export const panoramas = [
  {
    id: 'atacama_night', name: 'Атакама ночью', author: 'ESO/B. Tafreshi (twanight.org)',
    height: .32, rotation: .95, floorCrop: .285, platform: true,
    source: 'https://www.eso.org/public/images/uhd-img-8535pv2-cc-eq-extended/',
    license: 'https://creativecommons.org/licenses/by/4.0/',
  },
  polyHaven('urban_courtyard_02', 'Городской двор', 'Sergej Majboroda', 1.1),
  { ...polyHaven('round_platform', 'Кирпичная площадь', 'Sergej Majboroda', 1.1), retouched: true },
  polyHaven('suburban_parking_area', 'Пригород на закате', 'Jacopo Voltolina', 1.1),
  polyHaven('lush_dirt_path', 'Лесная тропа', 'Alexander Scholten', 1.05),
  polyHaven('kloofendal_48d_partly_cloudy', 'Холмы', 'Greg Zaal', .85),
  polyHaven('empty_play_room', 'Игровая комната', 'Greg Zaal, Jarod Guest', 1.15),
  polyHaven('studio_small_09', 'Фотостудия', 'Sergej Majboroda', 1.15),
].map(entry => ({ ...entry, texture: assets['./src/panoramas/' + entry.id + '.webp'] }))
