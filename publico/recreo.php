<?php
// Bro°: proxy de fuentes públicas, sin parámetros de URL ni datos del depósito.
//
// ESTE ES EL ÚNICO ARCHIVO DE LA APP QUE NECESITA PHP, y sirve solamente para
// el recreo. Si el hosting no tiene PHP, o este archivo no se sube, el recreo
// pierde el fútbol, la Fórmula 1 y las noticias -y lo dice en pantalla-, pero
// la radio, los ambientes y TODO el trabajo del depósito andan igual.
//
// Está acá, y no en el celular, por una razón sola: así no hay ninguna clave
// de ninguna API adentro de la app. Lo que sale del celular es un pedido sin
// datos; lo que entra es texto público. Del depósito no viaja nada.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
date_default_timezone_set('America/Montevideo');
$tipo = isset($_GET['tipo']) && is_string($_GET['tipo']) ? $_GET['tipo'] : '';
if (!in_array($tipo, array('futbol','noticias','f1'), true)) {
    http_response_code(400); echo '{"error":true}'; exit;
}
$cache = sys_get_temp_dir() . '/bro-recreo-' . hash('sha256', __DIR__ . ':' . $tipo . ':v4') . '.json';
$old = @json_decode((string) @file_get_contents($cache), true);
if (is_array($old) && isset($old['cuando']) && time()*1000 - $old['cuando'] < 600000) {
    echo json_encode($old, JSON_UNESCAPED_UNICODE); exit;
}
function fuente($url) {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER=>true, CURLOPT_CONNECTTIMEOUT=>4, CURLOPT_TIMEOUT=>9,
            CURLOPT_USERAGENT=>'Bro/1.8 (+https://sofisticado.uy/)', CURLOPT_FOLLOWLOCATION=>false));
        $data = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
        if ($code === 200 && is_string($data) && strlen($data) < 7000000) return $data;
        if ($code > 0) return '';
    }
    $ctx = stream_context_create(array('http'=>array('timeout'=>8,'follow_location'=>0,'user_agent'=>'Bro/1.8 (+https://sofisticado.uy/)')));
    $data = @file_get_contents($url, false, $ctx, 0, 7000000);
    return is_string($data) ? $data : '';
}
$out = null;
if ($tipo === 'futbol') {
    // Resultados oficiales AUF: la página pública se actualiza desde COMET.
    // No inferimos resultados de fechas pasadas que aún no tienen marcador.
    $raw = fuente('https://www.auf.org.uy/historico-temporadas/3/13/');
    if ($raw !== '' && class_exists('DOMDocument')) {
        libxml_use_internal_errors(true);
        $doc = new DOMDocument();
        if ($doc->loadHTML('<?xml encoding="UTF-8">' . $raw,LIBXML_NONET)) {
            $xp = new DOMXPath($doc);
            $rows = $xp->query('//*[contains(concat(" ",normalize-space(@class)," ")," item-fixture ")]');
            $partidos = array(); $vistos = array();
            foreach ($rows as $row) {
                $clubs=$xp->query('.//*[contains(concat(" ",normalize-space(@class)," ")," hidden-xs ")]',$row);
                $score=$xp->query('.//*[contains(concat(" ",normalize-space(@class)," ")," resultado ")]',$row);
                $date=$xp->query('.//*[contains(concat(" ",normalize-space(@class)," ")," fecha_estadio ")]//strong',$row);
                if ($clubs->length!==2 || !$score->length || !$date->length) continue;
                $local=trim($clubs->item(0)->textContent); $visita=trim($clubs->item(1)->textContent);
                $fecha=trim($date->item(0)->textContent);
                if (!preg_match('/^(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}:\d{2})/',$fecha,$m)) continue;
                $dt=DateTime::createFromFormat('d/m/Y H:i',$m[1].' '.$m[2]);
                if (!$dt || $dt->getTimestamp()<strtotime('-90 days') || $dt->getTimestamp()>strtotime('+45 days')) continue;
                $scoreText=trim($score->item(0)->textContent);
                $estado='pre'; $gl='';$gv='';
                if (preg_match('/^(?:\(\d+\)\s*)?(\d+)\s*-\s*(\d+)(?:\s*\(\d+\))?$/',$scoreText,$g)) {
                    $estado='post';$gl=$g[1];$gv=$g[2];
                } elseif ($dt->getTimestamp()<time() || $scoreText!=='') continue;
                $key=$local.'|'.$visita.'|'.$dt->format('c');
                if(isset($vistos[$key]))continue;$vistos[$key]=true;
                $partidos[]=array('local'=>$local,'visita'=>$visita,'fecha'=>$dt->format('c'),'estado'=>$estado,'golesLocal'=>$gl,'golesVisita'=>$gv);
            }
            usort($partidos,function($a,$b){return strcmp($a['fecha'],$b['fecha']);});
            if(count($partidos))$out=array('partidos'=>$partidos,'cuando'=>time()*1000,'fuente'=>'AUF');
        }
    }
}

if ($tipo === 'f1') {
    // Jolpica es la continuación pública de la API de Ergast, que cerró. No
    // pide clave. Se piden tres cosas y se arma una sola respuesta: la próxima
    // carrera, el campeonato de pilotos y el podio de la última.
    $f1 = array('cuando' => time()*1000);

    $raw = fuente('https://api.jolpi.ca/ergast/f1/current/next.json');
    $d = $raw !== '' ? json_decode($raw, true) : null;
    $c = isset($d['MRData']['RaceTable']['Races'][0]) ? $d['MRData']['RaceTable']['Races'][0] : null;
    if ($c) {
        $cuando = isset($c['date']) ? $c['date'] . (isset($c['time']) ? 'T' . $c['time'] : 'T00:00:00Z') : null;
        $f1['proxima'] = array(
            'ronda' => isset($c['round']) ? $c['round'] : '',
            'nombre' => isset($c['raceName']) ? $c['raceName'] : '',
            'circuito' => isset($c['Circuit']['Location']['locality']) ? $c['Circuit']['Location']['locality'] : '',
            'fecha' => $cuando
        );
    }

    $raw = fuente('https://api.jolpi.ca/ergast/f1/current/driverstandings.json');
    $d = $raw !== '' ? json_decode($raw, true) : null;
    $lista = isset($d['MRData']['StandingsTable']['StandingsLists'][0]['DriverStandings'])
        ? $d['MRData']['StandingsTable']['StandingsLists'][0]['DriverStandings'] : array();
    $campeonato = array();
    foreach ($lista as $x) {
        if (count($campeonato) >= 8) break;
        $campeonato[] = array(
            'piloto' => trim((isset($x['Driver']['givenName']) ? $x['Driver']['givenName'] : '') . ' ' . (isset($x['Driver']['familyName']) ? $x['Driver']['familyName'] : '')),
            'equipo' => isset($x['Constructors'][0]['name']) ? $x['Constructors'][0]['name'] : '',
            'puntos' => isset($x['points']) ? $x['points'] : '0'
        );
    }
    if (count($campeonato)) $f1['campeonato'] = $campeonato;

    $raw = fuente('https://api.jolpi.ca/ergast/f1/current/last/results.json');
    $d = $raw !== '' ? json_decode($raw, true) : null;
    $u = isset($d['MRData']['RaceTable']['Races'][0]) ? $d['MRData']['RaceTable']['Races'][0] : null;
    if ($u && isset($u['Results'])) {
        $podio = array();
        foreach (array_slice($u['Results'], 0, 3) as $r) {
            $podio[] = trim((isset($r['Driver']['givenName']) ? $r['Driver']['givenName'] : '') . ' ' . (isset($r['Driver']['familyName']) ? $r['Driver']['familyName'] : ''));
        }
        $f1['ultima'] = array('nombre' => isset($u['raceName']) ? $u['raceName'] : '', 'podio' => $podio);
    }

    // Una respuesta sin nada adentro no es una respuesta: que se note que la
    // fuente no contestó, en vez de mostrar una tarjeta vacía.
    if (isset($f1['proxima']) || isset($f1['campeonato']) || isset($f1['ultima'])) $out = $f1;
}

if ($tipo === 'noticias' || ($tipo === 'futbol' && ($out === null || empty($out['partidos'])))) {
    $raw = fuente('https://www.montevideo.com.uy/anxml.aspx?' . ($tipo === 'futbol' ? '1727' : '59'));
    if (function_exists('simplexml_load_string') && $raw !== '') {
        libxml_use_internal_errors(true);
        $xml = simplexml_load_string($raw,'SimpleXMLElement',LIBXML_NONET|LIBXML_NOCDATA);
        if ($xml && isset($xml->channel->item)) {
            $noticias = array();
            foreach ($xml->channel->item as $n) {
                $url = trim((string)$n->link); $parts = parse_url($url);
                if (!isset($parts['scheme'],$parts['host']) || $parts['scheme'] !== 'https' || !in_array(strtolower($parts['host']),array('www.montevideo.com.uy','montevideo.com.uy'),true)) continue;
                $title = trim(strip_tags((string)$n->title));
                if ($title === '') continue;
                if ($tipo === 'futbol' && !preg_match('/fútbol|futbol|uruguay|peñarol|nacional|celeste|auf|clausura|apertura|torque|danubio|liverpool|defensor|wanderers|cerro|racing|progreso|albion|boston river|central español|juventud|maldonado|liga|selección/iu',$title.' '.strip_tags((string)$n->description))) continue;
                $timestamp = strtotime((string)$n->pubDate);
                $descripcion = trim(html_entity_decode(strip_tags((string)$n->description), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                $palabras = preg_split('/\s+/u', $descripcion, -1, PREG_SPLIT_NO_EMPTY);
                $resumen = implode(' ', array_slice($palabras ?: array(), 0, 20));
                if (count($palabras ?: array()) > 20) $resumen .= '…';
                $noticias[] = array('titulo'=>$title,'resumen'=>$resumen,'url'=>$url,'fecha'=>$timestamp!==false?date('c',$timestamp):'');
                if (count($noticias)>=5) break;
            }
            if (count($noticias)) $out=array('noticias'=>$noticias,'cuando'=>time()*1000,'alternativa'=>($tipo==='futbol'));
        }
    }
}
if ($out !== null) {
    $json = json_encode($out, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    if ($json !== false) { @file_put_contents($cache,$json,LOCK_EX); echo $json; exit; }
}
if (is_array($old) && isset($old['cuando'])) { $old['viejo']=true; echo json_encode($old, JSON_UNESCAPED_UNICODE); }
else echo '{"error":true}';
