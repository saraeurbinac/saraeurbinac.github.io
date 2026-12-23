# Crea una página para cada dirección de la web (la usa .github/workflows/pages.yml al publicar; no hay que ejecutarla a mano).
# La web es una sola página (index.html) y GitHub Pages necesita un archivo por dirección para poder entrar, recargar o compartir:
#   /about  /work  /contact  /play  /work/<proyecto>, y lo mismo en inglés detrás de /en
# A cada una le pone su idioma, su título, su descripción y su imagen, que es lo que sale al compartir el enlace (WhatsApp, LinkedIn...).
# Uso: BASE_URL=https://... ruby .github/paginas.rb (en la carpeta de la web)

require 'json'
require 'cgi'
require 'fileutils'
Encoding.default_external = Encoding.default_internal = Encoding::UTF_8

SECTIONS = %w[about work contact play]   # las mismas que en js/i18n.js
LANGS = %w[es en]                        # la primera, sin prefijo

base = (ENV['BASE_URL'] || '').sub(%r{/+\z}, '')
html = File.read('index.html')
content = JSON.parse(File.read('content.json'))
light = File.exist?('img/projects-web/web.json') ? JSON.parse(File.read('img/projects-web/web.json')) : {}

# texto en un idioma (o en el otro, si falta)
tr = lambda do |value, lang|
  next value unless value.is_a?(Hash)
  [lang, *LANGS].map { |l| value[l] }.find { |v| v && !v.empty? } || ''
end
ui = ->(key, lang) { tr.(content.dig('ui', key) || '', lang) }
plain = ->(text) { CGI.unescapeHTML(text.to_s.gsub(/<[^>]+>/, '')).gsub(/\s+/, ' ').strip }
short = ->(text) { text.size > 200 ? "#{text[0, 197].sub(/\s+\S*\z/, '')}…" : text }

# imagen de un proyecto: su primera foto (la versión ligera, si la hay)
image = lambda do |project|
  media = (project['media'] || []).map { |m| m.is_a?(Hash) ? m['src'] : m }
  src = media.find { |m| m !~ /\.(mp4|webm|mov)\z/i } || media.first
  next nil unless src
  small = light.dig("#{project['folder']}/#{src}", 's')
  next nil if small.nil? && src =~ /\.(mp4|webm|mov)\z/i
  "/img/projects-web/#{project['folder']}/#{small || src}".split('/').map { |part| CGI.escape(part).gsub('+', '%20') }.join('/')
end

pages = [{ path: '', title: ->(l) { ui.('site.title', l) }, text: ->(l) { ui.('site.description', l) } }]
SECTIONS.each do |s|
  pages << { path: s, title: ->(l) { "#{ui.("nav.#{s}", l)} — Sara Urbina" }, text: ->(l) { ui.('site.description', l) } }
end
(content['projects'] || []).each do |project|
  slug = project['slug'].to_s
  next unless slug =~ /\A[a-z0-9-]+\z/
  pages << {
    path: "work/#{slug}",
    title: ->(l) { "#{tr.(project['title'], l)} — Sara Urbina" },
    text: ->(l) { short.(plain.([*tr.(project['description'], l)].first)) },
    image: image.(project),
  }
end

attr = ->(text) { CGI.escapeHTML(text.to_s) }
made = 0
pages.each do |page|
  urls = LANGS.map { |l| [l, "/#{[l == LANGS[0] ? nil : l, page[:path]].reject { |x| x.nil? || x.empty? }.join('/')}"] }.to_h
  LANGS.each do |lang|
    title = page[:title].(lang)
    text = page[:text].(lang)
    head = [%(<link rel="canonical" href="#{base}#{urls[lang]}">)]
    urls.each { |l, url| head << %(<link rel="alternate" hreflang="#{l}" href="#{base}#{url}">) }
    { 'og:type' => 'website', 'og:site_name' => 'Sara Urbina', 'og:title' => title, 'og:description' => text, 'og:url' => base + urls[lang],
      'og:image' => page[:image] && base + page[:image] }.each { |k, v| head << %(<meta property="#{k}" content="#{attr.(v)}">) if v }
    head << %(<meta name="twitter:card" content="#{page[:image] ? 'summary_large_image' : 'summary'}">)
    out = html
      .sub(/<html lang="\w+">/) { %(<html lang="#{lang}">) }
      .sub(%r{<title>.*?</title>}m) { "<title>#{attr.(title)}</title>" }
      .sub(/<meta name="description" content="[^"]*">/) { %(<meta name="description" content="#{attr.(text)}">) }
      .sub('</head>') { "    #{head.join("\n        ")}\n    </head>" }
    file = urls[lang].sub(%r{\A/}, '')
    # /work y /work/ (con y sin barra al final) abren lo mismo
    targets = file.empty? ? ['index.html'] : ["#{file}.html", "#{file}/index.html"]
    targets.each do |target|
      FileUtils.mkdir_p(File.dirname(target))
      File.write(target, out)
      made += 1
    end
  end
end
# cualquier otra dirección abre la home
File.write('404.html', html)
puts "#{pages.size * LANGS.size} direcciones, #{made} archivos"
