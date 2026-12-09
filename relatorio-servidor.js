// ============================================================
// SEATE - Relatório Individual do Servidor
// ============================================================
// Botão "Relatório" na tabela "Status dos Servidores / Colaboradores"
// (index.html). O gestor escolhe um mês/ano ou o ano inteiro e o
// sistema monta, a partir de TODOS os lançamentos do servidor no banco:
//   - Mês: lista dia a dia (atividade, quantidade, total do dia),
//          total por atividade e total geral do mês.
//   - Ano: tabela atividades x meses, com totais por linha e coluna.
// Exporta para Excel (CSV), PDF (html2pdf, a mesma ferramenta da página
// Estatística) ou impressão. Blocos (dia, linha, tabela pequena) nunca
// são cortados entre páginas.
//
// Depende de funções já existentes: dbCarregarRegistros (supabase-client.js),
// getLotacaoServidor, escapeHtml e feedback (common.js).
// ============================================================

(function () {
    'use strict';

    var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    var MESES_ABREV = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    var DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    var HTML2PDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';

    // Estado do relatório aberto no momento
    var estado = { nome: '', lotacao: '', registros: null, modelo: null, entrega: null, origem: 'periodo' };

    // ---------------- utilitários ----------------
    function esc(t) {
        if (typeof escapeHtml === 'function') return escapeHtml(t);
        return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function avisar(msg) { if (typeof feedback === 'function') feedback(msg); else alert(msg); }
    function num(n) { return Number(n || 0).toLocaleString('pt-BR'); }
    function pad2(n) { return String(n).padStart(2, '0'); }
    function dataBR(iso) { var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
    function diaSemana(iso) { var p = iso.split('-'); return DIAS_SEMANA[new Date(+p[0], +p[1] - 1, +p[2]).getDay()]; }
    function ordenarPt(a, b) { return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }); }
    function nomeArquivo(t) {
        return t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    }
    function agora() {
        var d = new Date();
        return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear() + ' às ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
    function dataHoraBR(iso) {
        if (!iso) return '';
        var d = new Date(iso);
        if (isNaN(d)) return '';
        return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');
    }
    function lotacaoDe(nome) {
        try { if (typeof getLotacaoServidor === 'function') return getLotacaoServidor(nome) || ''; } catch (e) {}
        return '';
    }

    // ---------------- estilos (tela, PDF e impressão) ----------------
    var CSS_RELATORIO = [
        '.rel-doc{font-family:"Segoe UI",Roboto,Arial,sans-serif;color:#1F2937;font-size:11px;line-height:1.35;background:#fff;}',
        '.rel-doc *{box-sizing:border-box;}',
        '.rel-cab{border-bottom:1.5px solid #1F4E79;padding-bottom:8px;margin-bottom:12px;}',
        '.rel-cab-topo{display:flex;justify-content:space-between;align-items:baseline;gap:12px;}',
        '.rel-titulo{font-size:14px;font-weight:600;color:#0F2D52;margin:0;}',
        '.rel-orgao{font-size:9.5px;color:#6B7280;text-align:right;}',
        '.rel-info{display:grid;grid-template-columns:2fr 1fr 1.2fr;gap:4px 16px;margin-top:8px;}',
        '.rel-info div{font-size:11px;}',
        '.rel-info span{display:block;font-size:8.5px;text-transform:uppercase;letter-spacing:.04em;color:#6B7280;}',
        '.rel-secao{font-size:11.5px;font-weight:600;color:#0F2D52;margin:14px 0 6px;}',
        '.rel-tab{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px;}',
        '.rel-tab th{background:#F3F4F6;color:#374151;font-weight:600;border:1px solid #D1D5DB;padding:4px 6px;text-align:left;}',
        '.rel-tab td{border:1px solid #E5E7EB;padding:3px 6px;vertical-align:top;word-wrap:break-word;}',
        '.rel-tab .n{text-align:right;white-space:nowrap;}',
        '.rel-tab .c{text-align:center;}',
        '.rel-tab tbody.rel-dia tr:first-child td{border-top:1px solid #D1D5DB;}',
        '.rel-tab .rel-sutil{color:#9CA3AF;}',
        '.rel-tab .rel-aus{color:#6B7280;font-style:italic;}',
        '.rel-tab tr.rel-total td{font-weight:600;background:#F9FAFB;border-top:1.5px solid #9CA3AF;color:#0F2D52;}',
        '.rel-tab.rel-anual{font-size:9.5px;}',
        '.rel-tab.rel-anual th,.rel-tab.rel-anual td{padding:3px 4px;}',
        '.rel-tab.rel-anual td.z{color:#C4C8CE;}',
        '.rel-resumo{display:flex;gap:24px;margin-top:10px;padding:6px 8px;border:1px solid #E5E7EB;background:#F9FAFB;font-size:10.5px;}',
        '.rel-resumo b{color:#0F2D52;}',
        '.rel-vazio{padding:18px;text-align:center;color:#6B7280;border:1px dashed #D1D5DB;}',
        '.rel-entrega{margin-top:6px;font-size:9.5px;color:#4B5563;}',
        '.rel-rodape{margin-top:14px;padding-top:6px;border-top:1px solid #E5E7EB;font-size:8.5px;color:#9CA3AF;display:flex;justify-content:space-between;}',
        // nunca quebrar estes blocos entre páginas
        '.rel-doc tr,.rel-doc tbody.rel-dia,.rel-bloco,.rel-cab,.rel-resumo{break-inside:avoid;page-break-inside:avoid;}',
        '.rel-secao{break-after:avoid;page-break-after:avoid;}',
        '.rel-doc thead{display:table-header-group;}',
        '.rel-doc tr:hover{background:none;}',
        // modal "Dados Estatísticos" (tela Principal): totais no padrão discreto
        '#listaAtividadesEstatistica th[style*="--destaque"]{background:#F3F4F6 !important;color:#374151 !important;}',
        '#listaAtividadesEstatistica td[style*="--destaque"]{background:#F3F4F6 !important;color:#0F2D52 !important;}',
        '#listaAtividadesEstatistica tr.linha-total-setor td{background:#F9FAFB !important;color:#0F2D52;border-top:1.5px solid #9CA3AF;}',
        '#listaAtividadesEstatistica tr.linha-total-combinado,#listaAtividadesEstatistica tr.linha-total-combinado td{background:#F9FAFB !important;color:#0F2D52;}',
        '#listaAtividadesEstatistica tr.linha-total-combinado td{border-top:1.5px solid #9CA3AF;}',
        '#listaAtividadesEstatistica #totalGeralBanner{background:#F9FAFB !important;border:1px solid #D1D5DB;border-top:2px solid #1F4E79;color:#0F2D52 !important;border-radius:10px !important;font-size:0.95rem;}'
    ].join('\n');

    var CSS_TELA = [
        '.btn-relatorio{background:transparent;border:1px solid var(--azul-institucional);border-radius:20px;padding:4px 14px;color:#000;font-weight:600;font-size:.7rem;cursor:pointer;transition:.2s;margin:0 4px;white-space:nowrap;}',
        '.btn-relatorio:hover{background:var(--azul-institucional);color:var(--branco);}',
        '@media (max-width:768px){.acoes-cell .btn-relatorio{padding:3px 8px;font-size:.6rem;}}',
        '.rel-modal{display:none;position:fixed;z-index:1000;inset:0;background:rgba(0,0,0,.45);backdrop-filter:blur(2px);overflow-y:auto;padding:24px 12px;}',
        '.rel-modal-box{background:#fff;margin:0 auto;max-width:460px;border-radius:18px;overflow:hidden;animation:slideDown .25s;}',
        '.rel-modal-box.rel-largo{max-width:980px;}',
        '.rel-modal-head{display:flex;justify-content:space-between;align-items:center;padding:14px 20px;background:var(--azul-marinho);color:#fff;}',
        '.rel-modal-head h3{font-size:1rem;margin:0;font-weight:600;}',
        '.rel-modal-head .rel-x{font-size:26px;cursor:pointer;line-height:1;}',
        '.rel-modal-body{padding:18px 20px;}',
        '.rel-opcoes{display:flex;gap:18px;margin-bottom:14px;font-size:.9rem;}',
        '.rel-opcoes label{display:flex;align-items:center;gap:6px;cursor:pointer;}',
        '.rel-campos{display:flex;gap:12px;flex-wrap:wrap;}',
        '.rel-campos .form-group{flex:1;min-width:130px;}',
        '.rel-campos select{width:100%;}',
        '.rel-modal-foot{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;padding:12px 20px;border-top:1px solid var(--cinza-borda);}',
        '.rel-previa{border:1px solid var(--cinza-borda);border-radius:10px;padding:22px 26px;max-height:62vh;overflow:auto;background:#fff;}',
        '.rel-carregando{padding:14px;text-align:center;color:#6B7280;font-size:.85rem;}',
        '.botoes-status{display:flex;flex-direction:column;gap:8px;align-items:stretch;flex-shrink:0;}',
        '.btn-relatorios-entregues{background:var(--branco);color:var(--azul-marinho);border:1px solid var(--azul-institucional);border-radius:30px;padding:8px 16px;cursor:pointer;font-weight:600;font-size:.75rem;height:36px;white-space:nowrap;transition:.2s;}',
        '.btn-relatorios-entregues:hover{background:var(--azul-institucional);color:var(--branco);}',
        '@media (max-width:768px){.card-header-com-botao .botoes-status{align-self:flex-start;}}',
        '.ent-filtros{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:14px;}',
        '.ent-filtros .form-group{min-width:140px;margin:0;}',
        '.ent-resumo{font-size:.85rem;color:#374151;margin-bottom:10px;}',
        '.ent-resumo b{color:var(--azul-marinho);}',
        '.ent-tab{width:100%;border-collapse:collapse;font-size:.8rem;}',
        '.ent-tab th{background:var(--cinza-suave);color:var(--azul-marinho);text-align:left;padding:8px;border-bottom:1px solid var(--cinza-borda);font-weight:600;}',
        '.ent-tab td{padding:7px 8px;border-bottom:1px solid var(--cinza-claro);vertical-align:middle;}',
        '.ent-tab tr:hover{background:transparent;}',
        '.ent-ok{color:#047857;font-weight:600;}',
        '.ent-pend{color:var(--perigo);font-weight:600;}',
        '.ent-sub{display:block;font-size:.72rem;color:#6B7280;font-weight:400;}',
        '.ent-acoes{display:flex;gap:6px;flex-wrap:wrap;}',
        '.ent-acoes button{background:transparent;border:1px solid var(--azul-institucional);border-radius:20px;padding:3px 10px;font-size:.7rem;font-weight:600;cursor:pointer;color:#000;}',
        '.ent-acoes button:hover{background:var(--azul-institucional);color:#fff;}',
        '.ent-acoes button.ent-excluir{border-color:var(--perigo);color:var(--perigo);}',
        '.ent-acoes button.ent-excluir:hover{background:var(--perigo);color:#fff;}',
        '.ent-lista{max-height:60vh;overflow:auto;}'
    ].join('\n');

    function injetarEstilos() {
        if (document.getElementById('estilos-relatorio-servidor')) return;
        var st = document.createElement('style');
        st.id = 'estilos-relatorio-servidor';
        st.textContent = CSS_TELA + '\n' + CSS_RELATORIO;
        document.head.appendChild(st);
    }

    // ---------------- modais ----------------
    function criarModais() {
        if (document.getElementById('relModalPeriodo')) return;
        var wrap = document.createElement('div');
        wrap.innerHTML =
            '<div id="relModalPeriodo" class="rel-modal"><div class="rel-modal-box">' +
                '<div class="rel-modal-head"><h3 id="relTituloPeriodo">Relatório</h3><span class="rel-x" data-rel-fechar="relModalPeriodo">&times;</span></div>' +
                '<div class="rel-modal-body">' +
                    '<div class="rel-opcoes">' +
                        '<label><input type="radio" name="relTipo" value="mes" checked> Mês</label>' +
                        '<label><input type="radio" name="relTipo" value="ano"> Ano inteiro</label>' +
                    '</div>' +
                    '<div class="rel-campos">' +
                        '<div class="form-group" id="relGrupoMes"><label>Mês</label><select id="relMes"></select></div>' +
                        '<div class="form-group"><label>Ano</label><select id="relAno"></select></div>' +
                    '</div>' +
                    '<div id="relStatusCarga" class="rel-carregando" style="display:none;"></div>' +
                '</div>' +
                '<div class="rel-modal-foot">' +
                    '<button class="btn btn-neutral" data-rel-fechar="relModalPeriodo">Cancelar</button>' +
                    '<button class="btn btn-primary" id="relBtnGerar">Gerar relatório</button>' +
                '</div>' +
            '</div></div>' +
            '<div id="relModalEntregues" class="rel-modal"><div class="rel-modal-box rel-largo">' +
                '<div class="rel-modal-head"><h3>Relatórios Entregues</h3><span class="rel-x" data-rel-fechar="relModalEntregues">&times;</span></div>' +
                '<div class="rel-modal-body">' +
                    '<div class="ent-filtros">' +
                        '<div class="form-group"><label>Mês</label><select id="entMes"></select></div>' +
                        '<div class="form-group"><label>Ano</label><select id="entAno"></select></div>' +
                    '</div>' +
                    '<div id="entResumo" class="ent-resumo"></div>' +
                    '<div id="entLista" class="ent-lista"></div>' +
                '</div>' +
            '</div></div>' +
            '<div id="relModalPrevia" class="rel-modal"><div class="rel-modal-box rel-largo">' +
                '<div class="rel-modal-head"><h3>Relatório do servidor</h3><span class="rel-x" data-rel-fechar="relModalPrevia">&times;</span></div>' +
                '<div class="rel-modal-body"><div id="relPrevia" class="rel-previa"></div></div>' +
                '<div class="rel-modal-foot">' +
                    '<button class="btn btn-neutral" id="relBtnVoltar">Alterar período</button>' +
                    '<button class="btn btn-neutral" id="relBtnCsv">Excel (CSV)</button>' +
                    '<button class="btn btn-primary" id="relBtnPdf">Gerar PDF</button>' +
                '</div>' +
            '</div></div>';
        while (wrap.firstChild) document.body.appendChild(wrap.firstChild);

        var selMes = document.getElementById('relMes');
        selMes.innerHTML = MESES.map(function (m, i) { return '<option value="' + i + '">' + m + '</option>'; }).join('');

        document.querySelectorAll('[data-rel-fechar]').forEach(function (el) {
            el.addEventListener('click', function () { fechar(el.getAttribute('data-rel-fechar')); });
        });
        document.querySelectorAll('input[name="relTipo"]').forEach(function (r) {
            r.addEventListener('change', function () {
                document.getElementById('relGrupoMes').style.display = tipoSelecionado() === 'mes' ? '' : 'none';
            });
        });
        document.getElementById('relBtnGerar').addEventListener('click', gerar);
        document.getElementById('relBtnVoltar').addEventListener('click', function () {
            fechar('relModalPrevia');
            abrir(estado.origem === 'entregues' ? 'relModalEntregues' : 'relModalPeriodo');
        });
        var selEntMes = document.getElementById('entMes');
        selEntMes.innerHTML = MESES.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + '</option>'; }).join('');
        selEntMes.addEventListener('change', carregarEntregues);
        document.getElementById('entAno').addEventListener('change', carregarEntregues);
        document.getElementById('entLista').addEventListener('click', function (ev) {
            var b = ev.target.closest('button[data-acao]');
            if (b) acaoEntregue(b.getAttribute('data-acao'), +b.getAttribute('data-idx'));
        });
        document.getElementById('relBtnCsv').addEventListener('click', exportarCSV);
        document.getElementById('relBtnPdf').addEventListener('click', gerarPDF);
    }

    function abrir(id) { document.getElementById(id).style.display = 'block'; }
    function fechar(id) { document.getElementById(id).style.display = 'none'; }
    function tipoSelecionado() {
        var r = document.querySelector('input[name="relTipo"]:checked');
        return r ? r.value : 'mes';
    }

    // ---------------- abertura ----------------
    async function abrirRelatorioServidor(nome) {
        injetarEstilos();
        criarModais();
        estado = { nome: nome, lotacao: lotacaoDe(nome), registros: null, modelo: null, entrega: null, origem: 'periodo' };
        document.getElementById('relTituloPeriodo').textContent = 'Relatório — ' + nome;
        document.getElementById('relBtnVoltar').textContent = 'Alterar período';

        var hoje = new Date();
        var selAno = document.getElementById('relAno');
        var selMes = document.getElementById('relMes');
        var status = document.getElementById('relStatusCarga');
        var btnGerar = document.getElementById('relBtnGerar');
        selAno.innerHTML = '<option value="' + hoje.getFullYear() + '">' + hoje.getFullYear() + '</option>';
        selMes.value = String(hoje.getMonth());
        status.style.display = 'block';
        status.textContent = 'Carregando lançamentos...';
        btnGerar.disabled = true;
        abrir('relModalPeriodo');

        var regs = null;
        try { regs = (typeof dbCarregarRegistros === 'function') ? await dbCarregarRegistros(nome) : null; }
        catch (e) { console.error('Relatório: erro ao carregar registros', e); }

        if (estado.nome !== nome) return; // o gestor abriu outro servidor nesse meio tempo
        if (!regs) {
            status.textContent = 'Não foi possível carregar os lançamentos deste servidor. Verifique a conexão e tente novamente.';
            return;
        }
        estado.registros = regs;

        // anos: todos em que há lançamentos, mais o ano atual
        var anos = {};
        anos[hoje.getFullYear()] = true;
        Object.keys(regs).forEach(function (d) { anos[d.slice(0, 4)] = true; });
        var lista = Object.keys(anos).sort().reverse();
        selAno.innerHTML = lista.map(function (a) { return '<option value="' + a + '">' + a + '</option>'; }).join('');
        selAno.value = String(hoje.getFullYear());

        var qtd = Object.keys(regs).length;
        status.textContent = qtd ? '' : 'Este servidor ainda não tem lançamentos registrados.';
        status.style.display = qtd ? 'none' : 'block';
        btnGerar.disabled = false;
    }

    // ---------------- montagem dos dados ----------------
    function itensDoDia(reg) {
        var itens = [];
        var ativs = (reg && reg.atividades) || {};
        Object.keys(ativs).forEach(function (a) {
            var q = +ativs[a] || 0;
            if (q > 0) itens.push({ ativ: a, qtd: q });
        });
        itens.sort(function (x, y) { return ordenarPt(x.ativ, y.ativ); });
        return itens;
    }

    // status possíveis do dia (valor gravado → rótulo exibido)
    var STATUS_DIA = [['', 'Ativo'], ['Ausente', 'Ausente'], ['Liberado', 'Liberado'], ['Folga', 'Folga'], ['Atestado', 'Atestado'], ['Ferias', 'Férias'], ['Feriado', 'Feriado'], ['Recesso', 'Recesso']];
    function nomeStatus(v) {
        var x = String(v || '').trim();
        for (var i = 0; i < STATUS_DIA.length; i++) {
            if (STATUS_DIA[i][0].toLowerCase() === x.toLowerCase() || STATUS_DIA[i][1].toLowerCase() === x.toLowerCase()) return STATUS_DIA[i][1];
        }
        return x || 'Ativo';
    }

    // variação em relação ao mês anterior (▲ crescimento · ▼ queda · = igual)
    function varMes(atual, anterior) {
        if (typeof variacaoMesAnterior === 'function') return variacaoMesAnterior(atual, anterior);
        if (!atual) return 'sem dados no mês';
        if (!anterior) return 'sem base de comparação';
        var v = (atual - anterior) * 100 / anterior;
        var t = Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
        return v > 0.049 ? '▲ ' + t : (v < -0.049 ? '▼ ' + t : '= 0,0%');
    }
    function totalDoMes(regs, ano, mes) { // mes de 0 a 11 (aceita -1 = dezembro do ano anterior)
        if (mes < 0) { ano = +ano - 1; mes = 11; }
        var prefixo = ano + '-' + pad2(mes + 1) + '-', t = 0;
        Object.keys(regs || {}).forEach(function (d) { if (d.indexOf(prefixo) === 0) itensDoDia(regs[d]).forEach(function (it) { t += it.qtd; }); });
        return t;
    }

    function montarMensal(regs, ano, mes) {
        var prefixo = ano + '-' + pad2(mes + 1) + '-';
        var datas = Object.keys(regs).filter(function (d) { return d.indexOf(prefixo) === 0; }).sort();
        var dias = [], porAtiv = {}, total = 0, diasComAtividade = 0;
        var status = {};
        STATUS_DIA.forEach(function (st) { status[st[1]] = 0; });
        datas.forEach(function (d) {
            var reg = regs[d];
            var itens = itensDoDia(reg);
            var aus = String((reg && reg.ausencia) || '').trim();
            if (!itens.length && !aus) return;
            var rotulo = aus ? nomeStatus(aus) : 'Ativo';
            status[rotulo] = (status[rotulo] || 0) + 1;
            var tDia = 0;
            itens.forEach(function (it) { tDia += it.qtd; porAtiv[it.ativ] = (porAtiv[it.ativ] || 0) + it.qtd; });
            if (itens.length) diasComAtividade++;
            total += tDia;
            dias.push({ data: d, semana: diaSemana(d), ausencia: aus, itens: itens, total: tDia });
        });
        var resumo = Object.keys(porAtiv).sort(ordenarPt).map(function (a) { return { ativ: a, qtd: porAtiv[a] }; });
        return {
            tipo: 'mes', ano: ano, mes: mes,
            periodo: MESES[mes] + ' de ' + ano,
            totalMesAnterior: totalDoMes(regs, ano, mes - 1),
            nomeMesAnterior: mes > 0 ? MESES[mes - 1] + '/' + ano : MESES[11] + '/' + (+ano - 1),
            dias: dias, resumo: resumo, total: total, diasComAtividade: diasComAtividade, status: status
        };
    }

    function montarAnual(regs, ano) {
        var prefixo = ano + '-';
        var matriz = {}, totMes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], total = 0, dias = {};
        Object.keys(regs).forEach(function (d) {
            if (d.indexOf(prefixo) !== 0) return;
            var m = parseInt(d.slice(5, 7), 10) - 1;
            itensDoDia(regs[d]).forEach(function (it) {
                if (!matriz[it.ativ]) matriz[it.ativ] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
                matriz[it.ativ][m] += it.qtd;
                totMes[m] += it.qtd;
                total += it.qtd;
                dias[d] = true;
            });
        });
        var linhas = Object.keys(matriz).sort(ordenarPt).map(function (a) {
            return { ativ: a, meses: matriz[a], total: matriz[a].reduce(function (s, v) { return s + v; }, 0) };
        });
        return {
            tipo: 'ano', ano: ano,
            periodo: 'Ano de ' + ano,
            totalDezAnterior: totalDoMes(regs, ano, -1),
            linhas: linhas, totMes: totMes, total: total, diasComAtividade: Object.keys(dias).length
        };
    }

    // ---------------- HTML do relatório ----------------
    function htmlCabecalho(m) {
        return '<div class="rel-cab">' +
            '<div class="rel-cab-topo"><h2 class="rel-titulo">Relatório Individual de Atividades</h2>' +
            '<div class="rel-orgao">SEATE · Justiça Federal – SJDF</div></div>' +
            '<div class="rel-info">' +
                '<div><span>Servidor / Colaborador</span>' + esc(estado.nome) + '</div>' +
                '<div><span>Lotação</span>' + esc(estado.lotacao || '—') + '</div>' +
                '<div><span>Período</span>' + esc(m.periodo) + '</div>' +
            '</div>' +
            (estado.entrega ? '<div class="rel-entrega">Relatório entregue pelo servidor em ' + dataHoraBR(estado.entrega.ultima) +
                (estado.entrega.envios > 1 ? ' (' + estado.entrega.envios + 'º envio — substitui os anteriores)' : '') + '</div>' : '') +
            '</div>';
    }

    function htmlRodape() {
        return '<div class="rel-rodape"><span>SEATE – Sistema de Gestão de Atividades</span><span>Gerado em ' + agora() + '</span></div>';
    }

    function htmlResumoGeral(m) {
        var h = '<div class="rel-resumo" style="flex-wrap:wrap;row-gap:4px;">' +
            '<div>Dias com atividade: <b>' + num(m.diasComAtividade) + '</b></div>' +
            '<div>Total geral do período: <b>' + num(m.total) + '</b></div>';
        if (m.tipo === 'mes' && estado.origem !== 'entregues') { // a cópia entregue só tem o próprio mês
            h += '<div>Em relação a ' + esc(m.nomeMesAnterior) + ': <b>' + varMes(m.total, m.totalMesAnterior) + '</b></div>';
        }
        if (m.tipo === 'ano') {
            var ultimo = -1;
            m.totMes.forEach(function (v, i) { if (v > 0) ultimo = i; });
            if (ultimo >= 0) {
                var antUlt = ultimo > 0 ? m.totMes[ultimo - 1] : m.totalDezAnterior;
                h += '<div>' + MESES[ultimo] + ' em relação ao mês anterior: <b>' + varMes(m.totMes[ultimo], antUlt) + '</b></div>';
            }
        }
        if (m.tipo === 'mes' && m.status) {
            h += '<div style="flex-basis:100%;border-top:1px solid #E5E7EB;padding-top:4px;">Dias por status no mês: ' +
                 Object.keys(m.status).map(function (k) { return k + ' <b>' + num(m.status[k]) + '</b>'; }).join(' · ') + '</div>';
        }
        return h + '</div>';
    }

    function htmlMensal(m) {
        var h = htmlCabecalho(m);
        if (!m.dias.length) {
            return h + '<div class="rel-vazio">Nenhum lançamento registrado em ' + esc(m.periodo) + '.</div>' + htmlRodape();
        }
        h += '<div class="rel-secao">Lançamentos dia a dia</div>';
        h += '<table class="rel-tab"><colgroup><col style="width:13%"><col style="width:12%"><col><col style="width:11%"><col style="width:13%"></colgroup>' +
             '<thead><tr><th>Data</th><th>Dia</th><th>Atividade</th><th class="n">Quantidade</th><th class="n">Total do dia</th></tr></thead>';
        m.dias.forEach(function (d) {
            h += '<tbody class="rel-dia">';
            if (!d.itens.length) {
                h += '<tr><td>' + dataBR(d.data) + '</td><td>' + d.semana + '</td><td class="rel-aus">' + esc(d.ausencia) + '</td><td class="n rel-sutil">—</td><td class="n rel-sutil">0</td></tr>';
            } else {
                d.itens.forEach(function (it, i) {
                    var primeira = i === 0;
                    h += '<tr>' +
                        '<td>' + (primeira ? dataBR(d.data) : '') + '</td>' +
                        '<td>' + (primeira ? d.semana : '') + '</td>' +
                        '<td>' + esc(it.ativ) + '</td>' +
                        '<td class="n">' + num(it.qtd) + '</td>' +
                        '<td class="n">' + (primeira ? '<b>' + num(d.total) + '</b>' + (d.ausencia ? '<div class="rel-aus">' + esc(d.ausencia) + '</div>' : '') : '') + '</td>' +
                    '</tr>';
                });
            }
            h += '</tbody>';
        });
        h += '</table>';

        h += '<div class="rel-bloco"><div class="rel-secao">Total por atividade no mês</div>';
        h += '<table class="rel-tab"><colgroup><col><col style="width:14%"><col style="width:12%"></colgroup>' +
             '<thead><tr><th>Atividade</th><th class="n">Quantidade</th><th class="n">% do total</th></tr></thead><tbody>';
        m.resumo.forEach(function (r) {
            var pct = m.total ? (r.qtd * 100 / m.total) : 0;
            h += '<tr><td>' + esc(r.ativ) + '</td><td class="n">' + num(r.qtd) + '</td><td class="n">' + pct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%</td></tr>';
        });
        h += '<tr class="rel-total"><td>TOTAL GERAL</td><td class="n">' + num(m.total) + '</td><td class="n">100,0%</td></tr>';
        h += '</tbody></table>';
        h += htmlResumoGeral(m) + '</div>' + htmlRodape();
        return h;
    }

    function htmlAnual(m) {
        var h = htmlCabecalho(m);
        if (!m.linhas.length) {
            return h + '<div class="rel-vazio">Nenhum lançamento registrado no ano de ' + m.ano + '.</div>' + htmlRodape();
        }
        h += '<div class="rel-bloco"><div class="rel-secao">Atividades por mês</div>';
        h += '<table class="rel-tab rel-anual"><colgroup><col style="width:25%">';
        for (var i = 0; i < 12; i++) h += '<col>';
        h += '<col style="width:7%"></colgroup><thead><tr><th>Atividade</th>';
        MESES_ABREV.forEach(function (mm) { h += '<th class="c">' + mm + '</th>'; });
        h += '<th class="n">Total</th></tr></thead><tbody>';
        m.linhas.forEach(function (l) {
            h += '<tr><td>' + esc(l.ativ) + '</td>';
            l.meses.forEach(function (v) { h += '<td class="c' + (v ? '' : ' z') + '">' + (v ? num(v) : '–') + '</td>'; });
            h += '<td class="n"><b>' + num(l.total) + '</b></td></tr>';
        });
        h += '<tr class="rel-total"><td>TOTAL GERAL</td>';
        m.totMes.forEach(function (v) { h += '<td class="c">' + num(v) + '</td>'; });
        h += '<td class="n">' + num(m.total) + '</td></tr>';
        h += '<tr><td style="font-size:8.5px;color:#475569;">Variação vs mês anterior</td>';
        m.totMes.forEach(function (v, i) {
            var ant = i > 0 ? m.totMes[i - 1] : m.totalDezAnterior;
            h += '<td class="c" style="font-size:8px;color:#475569;">' + (v || ant ? varMes(v, ant).replace('sem base de comparação', '–').replace('sem dados no mês', '–') : '–') + '</td>';
        });
        h += '<td></td></tr>';
        h += '</tbody></table>';
        h += htmlResumoGeral(m) + '</div>' + htmlRodape();
        return h;
    }

    function htmlRelatorio(m) {
        return '<div class="rel-doc">' + (m.tipo === 'mes' ? htmlMensal(m) : htmlAnual(m)) + '</div>';
    }

    // ---------------- gerar / pré-visualizar ----------------
    function gerar() {
        if (!estado.registros) { avisar('Aguarde o carregamento dos lançamentos.'); return; }
        var ano = document.getElementById('relAno').value;
        var mes = parseInt(document.getElementById('relMes').value, 10);
        estado.modelo = tipoSelecionado() === 'mes' ? montarMensal(estado.registros, ano, mes) : montarAnual(estado.registros, ano);
        document.getElementById('relPrevia').innerHTML = htmlRelatorio(estado.modelo);
        fechar('relModalPeriodo');
        abrir('relModalPrevia');
    }

    function sufixoArquivo() {
        var m = estado.modelo;
        var per = m.tipo === 'mes' ? (m.ano + '_' + pad2(m.mes + 1)) : String(m.ano);
        return 'Relatorio_' + nomeArquivo(estado.nome) + '_' + per;
    }

    // ---------------- Excel (CSV) ----------------
    function csvCampo(v) {
        var s = String(v == null ? '' : v);
        return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }

    function exportarCSV() {
        var m = estado.modelo;
        if (!m) return;
        var L = [];
        L.push(['Relatório Individual de Atividades']);
        L.push(['Servidor/Colaborador', estado.nome]);
        L.push(['Lotação', estado.lotacao || '']);
        L.push(['Período', m.periodo]);
        if (estado.entrega) L.push(['Entregue pelo servidor em', dataHoraBR(estado.entrega.ultima)]);
        L.push([]);
        if (m.tipo === 'mes') {
            L.push(['Data', 'Dia', 'Situação', 'Atividade', 'Quantidade', 'Total do dia']);
            m.dias.forEach(function (d) {
                if (!d.itens.length) { L.push([dataBR(d.data), d.semana, d.ausencia, '', 0, 0]); return; }
                d.itens.forEach(function (it, i) {
                    L.push([dataBR(d.data), d.semana, d.ausencia, it.ativ, it.qtd, i === 0 ? d.total : '']);
                });
            });
            L.push([]);
            L.push(['Atividade', 'Quantidade']);
            m.resumo.forEach(function (r) { L.push([r.ativ, r.qtd]); });
            L.push(['TOTAL GERAL', m.total]);
            if (estado.origem !== 'entregues') L.push(['Variação em relação a ' + m.nomeMesAnterior, varMes(m.total, m.totalMesAnterior)]);
            L.push([]);
            L.push(['Status do dia', 'Quantidade de dias']);
            Object.keys(m.status || {}).forEach(function (k) { L.push([k, m.status[k]]); });
        } else {
            L.push(['Atividade'].concat(MESES, ['Total']));
            m.linhas.forEach(function (l) { L.push([l.ativ].concat(l.meses, [l.total])); });
            L.push(['TOTAL GERAL'].concat(m.totMes, [m.total]));
            L.push(['Variação vs mês anterior'].concat(m.totMes.map(function (v, i) { return varMes(v, i > 0 ? m.totMes[i - 1] : m.totalDezAnterior); }), ['']));
        }
        var csv = L.map(function (row) { return row.map(csvCampo).join(';'); }).join('\r\n');
        var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
        var link = document.createElement('a');
        var url = URL.createObjectURL(blob);
        link.href = url;
        link.download = sufixoArquivo() + '.csv';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        avisar('Arquivo Excel (CSV) gerado.');
    }

    // ---------------- Imprimir ----------------
    function imprimir() {
        var m = estado.modelo;
        if (!m) return;
        var orientacao = m.tipo === 'ano' ? 'landscape' : 'portrait';
        var w = window.open('', '_blank');
        if (!w) { avisar('Permita pop-ups deste site para imprimir.'); return; }
        w.document.open();
        w.document.write('<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>' + esc(sufixoArquivo()) + '</title>' +
            '<style>@page{size:A4 ' + orientacao + ';margin:12mm;}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' + CSS_RELATORIO + '</style>' +
            '</head><body>' + htmlRelatorio(m) + '</body></html>');
        w.document.close();
        w.focus();
        setTimeout(function () { w.print(); }, 300);
    }

    // ---------------- PDF (html2pdf) ----------------
    var _html2pdfPromise = null;
    function carregarHtml2pdf() {
        if (typeof html2pdf !== 'undefined') return Promise.resolve();
        if (_html2pdfPromise) return _html2pdfPromise;
        _html2pdfPromise = new Promise(function (ok, falha) {
            var s = document.createElement('script');
            s.src = HTML2PDF_URL;
            s.onload = function () { ok(); };
            s.onerror = function () { _html2pdfPromise = null; falha(new Error('html2pdf indisponível')); };
            document.head.appendChild(s);
        });
        return _html2pdfPromise;
    }

    async function gerarPDF() {
        var m = estado.modelo;
        if (!m) return;
        var btn = document.getElementById('relBtnPdf');
        btn.disabled = true;
        var textoOriginal = btn.textContent;
        btn.textContent = 'Gerando...';
        var paisagem = m.tipo === 'ano';
        // largura útil da página A4 (margens de 10 mm) em pixels CSS
        var largura = paisagem ? 1045 : 718;
        var box = document.createElement('div');
        // fica no canto da página, por baixo de tudo (o html2canvas precisa dele
        // posicionado em 0,0 para não cortar/deslocar o conteúdo)
        box.style.cssText = 'position:absolute;left:0;top:0;width:' + largura + 'px;background:#fff;z-index:-1;pointer-events:none;';
        box.innerHTML = htmlRelatorio(m);
        box.firstChild.style.padding = '0 6px'; // folga para as bordas da tabela não encostarem na margem
        { var _guardaPdf = document.createElement('div'); _guardaPdf.className = 'guarda-pdf'; _guardaPdf.style.cssText = 'position:fixed;left:-200000px;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;'; _guardaPdf.appendChild(box); document.body.appendChild(_guardaPdf); } // fora da tela: o html2pdf copia o conteúdo para a área invisível dele; o original não aparece mais no canto da página
        try {
            await carregarHtml2pdf();
            await salvarPdfSemBranco(html2pdf().set({
                margin: 10,
                filename: sufixoArquivo() + '.pdf',
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true, letterRendering: true, logging: false, width: largura, windowWidth: largura, scrollX: 0, scrollY: 0, x: 0, y: 0 },
                jsPDF: { unit: 'mm', format: 'a4', orientation: paisagem ? 'landscape' : 'portrait' },
                pagebreak: { mode: ['css'], avoid: ['tr', 'tbody.rel-dia', '.rel-bloco', '.rel-cab', '.rel-resumo', '.rel-rodape'] }
            }).from(box.firstChild));
            avisar('PDF gerado com sucesso!');
        } catch (e) {
            console.error('Relatório PDF:', e);
            avisar('Não foi possível gerar o PDF. Tente novamente.');
        } finally {
            if (box && box.parentNode) { var _gp = box.parentNode; _gp.removeChild(box); if (_gp !== document.body && _gp.parentNode) _gp.parentNode.removeChild(_gp); }
            btn.disabled = false;
            btn.textContent = textoOriginal;
        }
    }

    // ================= RELATÓRIOS ENTREGUES PELOS SERVIDORES =================
    var entregues = []; // linhas exibidas no painel

    // anoForcado/mesForcado (mês 0-11) opcionais: usados na abertura automática
    function abrirRelatoriosEntregues(anoForcado, mesForcado) {
        injetarEstilos();
        criarModais();
        var hoje = new Date();
        // padrão: mês de referência definido pelo gestor na tela Principal
        var mesRef = (typeof mesConfigurado !== 'undefined' && !isNaN(parseInt(mesConfigurado, 10))) ? parseInt(mesConfigurado, 10) : hoje.getMonth();
        var anoRef = (typeof anoConfigurado !== 'undefined' && !isNaN(parseInt(anoConfigurado, 10))) ? parseInt(anoConfigurado, 10) : hoje.getFullYear();
        if (typeof anoForcado === 'number' && typeof mesForcado === 'number') { anoRef = anoForcado; mesRef = mesForcado; }
        var selAno = document.getElementById('entAno');
        var anos = [];
        for (var a = Math.max(hoje.getFullYear(), anoRef); a >= Math.min(2026, anoRef); a--) anos.push(a);
        selAno.innerHTML = anos.map(function (a) { return '<option value="' + a + '">' + a + '</option>'; }).join('');
        selAno.value = String(anoRef);
        document.getElementById('entMes').value = String(mesRef + 1);
        abrir('relModalEntregues');
        carregarEntregues();
    }

    async function idServidor(nome) {
        try { if (typeof obterServidorPorNome === 'function') { var s = await obterServidorPorNome(nome); return s ? String(s.id) : null; } } catch (e) {}
        return null;
    }

    async function carregarEntregues() {
        var ano = +document.getElementById('entAno').value;
        var mes = +document.getElementById('entMes').value;
        var lista = document.getElementById('entLista');
        var resumo = document.getElementById('entResumo');
        resumo.textContent = '';
        lista.innerHTML = '<div class="rel-carregando">Carregando...</div>';
        if (typeof db === 'undefined' || !db || typeof db.from !== 'function') {
            lista.innerHTML = '<div class="rel-vazio">Sem conexão com o banco de dados.</div>';
            return;
        }
        var r;
        try {
            r = await db.from('relatorios_entregues')
                .select('servidor_id, servidor_nome, lotacao, ano, mes, dados, envios, primeira_entrega, ultima_entrega')
                .eq('ano', ano).eq('mes', mes);
        } catch (e) { r = { error: e }; }
        if (+document.getElementById('entAno').value !== ano || +document.getElementById('entMes').value !== mes) return; // trocou o filtro no meio
        if (r.error) {
            console.error('Relatórios entregues:', r.error);
            lista.innerHTML = '<div class="rel-vazio">Não foi possível carregar os relatórios entregues. ' +
                'Confira se o script SQL "12_relatorios_entregues.sql" foi executado no Supabase e se você está logado.</div>';
            return;
        }
        var porId = {}, porNome = {};
        (r.data || []).forEach(function (e) { porId[String(e.servidor_id)] = e; porNome[e.servidor_nome] = e; });

        var ativos = (typeof servidores !== 'undefined' && Array.isArray(servidores)) ? servidores.slice() : [];
        var usados = {};
        entregues = [];
        for (var i = 0; i < ativos.length; i++) {
            var nome = ativos[i];
            var id = await idServidor(nome);
            var e = (id && porId[id]) || porNome[nome] || null;
            if (e) usados[String(e.servidor_id)] = true;
            entregues.push({ nome: nome, lotacao: lotacaoDe(nome) || (e && e.lotacao) || '', entrega: e });
        }
        (r.data || []).forEach(function (e) { // entregas de quem não está mais na lista (ex.: inativo)
            if (!usados[String(e.servidor_id)]) entregues.push({ nome: e.servidor_nome, lotacao: e.lotacao || '', entrega: e, inativo: true });
        });
        // ordem: a mesma da lista "Servidores e Colaboradores Cadastrados" (inativos no fim)

        var qtdOk = entregues.filter(function (x) { return x.entrega && !x.inativo; }).length;
        resumo.innerHTML = MESES[mes - 1] + ' de ' + ano + ': <b>' + qtdOk + '</b> de <b>' + ativos.length + '</b> servidores entregaram o relatório.';

        if (!entregues.length) { lista.innerHTML = '<div class="rel-vazio">Nenhum servidor cadastrado.</div>'; return; }
        var h = '<table class="ent-tab tabela-cartoes"><thead><tr><th>Servidor / Colaborador</th><th>Lotação</th><th>Situação</th><th>Ações</th></tr></thead><tbody>';
        entregues.forEach(function (x, idx) {
            h += '<tr><td class="c-nome">' + esc(x.nome) + (x.inativo ? ' <span class="ent-sub">(inativo)</span>' : '') + '</td><td class="c-lotacao">' + esc(x.lotacao || '—') + '</td>';
            if (x.entrega) {
                h += '<td class="c-status"><span class="ent-ok">Entregue</span><span class="ent-sub">' + dataHoraBR(x.entrega.ultima_entrega) +
                     (x.entrega.envios > 1 ? ' · ' + x.entrega.envios + ' envios' : '') + '</span></td>' +
                     '<td class="c-acoes"><div class="ent-acoes">' +
                        '<button data-acao="ver" data-idx="' + idx + '">Visualizar</button>' +
                        '<button data-acao="pdf" data-idx="' + idx + '">PDF</button>' +
                        '<button data-acao="csv" data-idx="' + idx + '">Excel</button>' +
                        '<button data-acao="excluir" data-idx="' + idx + '" class="ent-excluir">Excluir entrega</button>' +
                     '</div></td>';
            } else {
                h += '<td class="c-status"><span class="ent-pend">Pendente</span></td><td class="c-acoes"></td>';
            }
            h += '</tr>';
        });
        h += '</tbody></table>';
        lista.innerHTML = h;
    }

    async function excluirEntrega(x) {
        var e = x.entrega;
        var periodo = MESES[e.mes - 1] + '/' + e.ano;
        if (!confirm('Excluir a entrega do relatório de ' + periodo + ' de ' + x.nome + '?\n\n' +
                     'O servidor voltará a ficar PENDENTE para este mês e precisará entregar novamente.')) return;
        try {
            var r = await db.from('relatorios_entregues').delete()
                .eq('servidor_id', e.servidor_id).eq('ano', e.ano).eq('mes', e.mes).select('id');
            if (r.error) throw r.error;
            if (!r.data || !r.data.length) throw new Error('nenhuma linha excluída (sem permissão?)');
            avisar('Entrega de ' + x.nome + ' (' + periodo + ') excluída. Servidor pendente novamente.');
        } catch (err) {
            console.error('Excluir entrega:', err);
            avisar('Não foi possível excluir a entrega. Verifique se você está logado.');
        }
        carregarEntregues();
    }

    function acaoEntregue(acao, idx) {
        var x = entregues[idx];
        if (!x || !x.entrega) return;
        if (acao === 'excluir') { excluirEntrega(x); return; }
        var e = x.entrega;
        estado = {
            nome: x.nome, lotacao: e.lotacao || x.lotacao, registros: e.dados || {}, modelo: null,
            entrega: { ultima: e.ultima_entrega, envios: e.envios || 1 }, origem: 'entregues'
        };
        estado.modelo = montarMensal(estado.registros, String(e.ano), e.mes - 1);
        if (acao === 'ver') {
            document.getElementById('relPrevia').innerHTML = htmlRelatorio(estado.modelo);
            document.getElementById('relBtnVoltar').textContent = 'Voltar à lista';
            fechar('relModalEntregues');
            abrir('relModalPrevia');
        } else if (acao === 'pdf') gerarPDF();
        else if (acao === 'csv') exportarCSV();
        else if (acao === 'imprimir') imprimir();
    }

    // ================= DADOS ESTATÍSTICOS DO ANO (PDF / Excel) =================
    // Lê a tabela exatamente como está no modal "Dados Estatísticos" do ano
    // aberto (SEATE, NAHORA, totais) e gera o PDF ou o Excel (CSV).
    function lerTabelaDadosAno() {
        var lista = document.getElementById('listaAtividadesEstatistica');
        if (!lista) return null;
        var setores = [];
        lista.querySelectorAll('.titulo-secao').forEach(function (tit) {
            var nomeSetor = tit.textContent.replace(/[^A-Za-zÀ-ÿ ]/g, '').trim();
            var cont = tit.nextElementSibling;
            var tab = cont ? cont.querySelector('table') : null;
            if (!tab) return;
            var linhas = [];
            tab.querySelectorAll('tbody tr').forEach(function (tr) {
                if (tr.classList.contains('linha-total-setor')) return;
                var ins = tr.querySelectorAll('input.input-mes-estatistica');
                if (!ins.length) return;
                var vals = Array.prototype.map.call(ins, function (i) { return parseInt(i.value, 10) || 0; });
                linhas.push({ ativ: tr.cells[0].textContent.trim(), meses: vals, total: vals.reduce(function (s, v) { return s + v; }, 0) });
            });
            var totMes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
            linhas.forEach(function (l) { l.meses.forEach(function (v, i) { totMes[i] += v; }); });
            setores.push({ nome: nomeSetor, linhas: linhas, totMes: totMes, total: totMes.reduce(function (s, v) { return s + v; }, 0) });
        });
        if (!setores.length) return null;
        var comb = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        setores.forEach(function (s) { s.totMes.forEach(function (v, i) { comb[i] += v; }); });
        var ano = (typeof anoEstatisticaSelecionado !== 'undefined' && anoEstatisticaSelecionado) ? String(anoEstatisticaSelecionado) : '';
        var tituloModal = (document.getElementById('modalEstatisticaTitulo') || {}).textContent || '';
        var fonte = (typeof anoSoRegistros === 'function' && anoSoRegistros(ano)) ? 'Registros dos servidores'
                  : (typeof anoUsaRegistros === 'function' && anoUsaRegistros(ano)) ? 'Registros dos servidores + dados digitados'
                  : 'Dados digitados (Dados Estatísticos)';
        // variação de cada mês em relação ao anterior (sobre o total combinado; janeiro não tem base no próprio ano)
        // janeiro: dezembro do ano anterior, quando o modal já o buscou
        var linhaVar = lista.querySelector('.linha-variacao-combinado');
        var dezAnt = (linhaVar && linhaVar.hasAttribute('data-dez-anterior')) ? (parseInt(linhaVar.getAttribute('data-dez-anterior'), 10) || 0) : null;
        var variacoes = comb.map(function (v, i) { return i === 0 ? (dezAnt === null ? 'sem base de comparação' : varMes(v, dezAnt)) : varMes(v, comb[i - 1]); });
        return { ano: ano, titulo: tituloModal, fonte: fonte, setores: setores, comb: comb, variacoes: variacoes, total: comb.reduce(function (s, v) { return s + v; }, 0) };
    }

    function exportarDadosAnoExcel() {
        var d = lerTabelaDadosAno();
        if (!d) { avisar('Abra um ano em "Dados Estatísticos" primeiro.'); return; }
        var L = [['Dados Estatísticos - ' + d.ano], ['Fonte', d.fonte], []];
        L.push(['Setor', 'Atividade'].concat(MESES, ['Total']));
        d.setores.forEach(function (s) {
            s.linhas.forEach(function (l) { L.push([s.nome, l.ativ].concat(l.meses, [l.total])); });
            L.push([s.nome, 'TOTAL ' + s.nome].concat(s.totMes, [s.total]));
            L.push([]);
        });
        if (d.setores.length > 1) L.push([d.setores.map(function (x) { return x.nome; }).join(' + '), 'Total mensal combinado'].concat(d.comb, [d.total]));
        L.push(['TOTAL GERAL ' + d.ano, '', '', '', '', '', '', '', '', '', '', '', '', '', d.total]);
        L.push(['Variação vs mês anterior', ''].concat(d.variacoes, ['']));
        var csv = L.map(function (row) { return row.map(csvCampo).join(';'); }).join('\r\n');
        var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
        var a = document.createElement('a');
        var url = URL.createObjectURL(blob);
        a.href = url; a.download = 'Dados_Estatisticos_' + d.ano + '.csv';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        avisar('Arquivo Excel (CSV) gerado.');
    }

    var gerandoDadosAno = false;
    async function exportarDadosAnoPDF() {
        if (gerandoDadosAno) return;
        var d = lerTabelaDadosAno();
        if (!d) { avisar('Abra um ano em "Dados Estatísticos" primeiro.'); return; }
        injetarEstilos();
        gerandoDadosAno = true;
        avisar('Gerando PDF...');
        var largura = 1045; // A4 paisagem
        var box = document.createElement('div');
        try {
            var h = '<div class="rel-cab"><div class="rel-cab-topo"><h2 class="rel-titulo">Dados Estatísticos – ' + esc(d.ano) + '</h2>' +
                    '<div class="rel-orgao">SEATE · Justiça Federal – SJDF</div></div>' +
                    '<div class="rel-info"><div><span>Ano</span>' + esc(d.ano) + '</div><div><span>Fonte dos números</span>' + esc(d.fonte) + '</div>' +
                    '<div><span>Gerado em</span>' + agora() + '</div></div></div>';
            d.setores.forEach(function (s) {
                h += '<div class="rel-bloco"><div class="rel-secao">' + esc(s.nome) + '</div>' +
                     '<table class="rel-tab rel-anual"><colgroup><col style="width:24%">';
                for (var i = 0; i < 12; i++) h += '<col>';
                h += '<col style="width:7%"></colgroup><thead><tr><th>Atividade</th>';
                MESES_ABREV.forEach(function (m) { h += '<th class="c">' + m + '</th>'; });
                h += '<th class="n">Total</th></tr></thead><tbody>';
                s.linhas.forEach(function (l) {
                    h += '<tr><td>' + esc(l.ativ) + '</td>';
                    l.meses.forEach(function (v) { h += '<td class="c' + (v ? '' : ' z') + '">' + (v ? num(v) : '–') + '</td>'; });
                    h += '<td class="n"><b>' + num(l.total) + '</b></td></tr>';
                });
                h += '<tr class="rel-total"><td>TOTAL ' + esc(s.nome) + '</td>';
                s.totMes.forEach(function (v) { h += '<td class="c">' + num(v) + '</td>'; });
                h += '<td class="n">' + num(s.total) + '</td></tr></tbody></table></div>';
            });
            if (d.setores.length > 1) {
                h += '<div class="rel-bloco"><div class="rel-secao">' + esc(d.setores.map(function (x) { return x.nome; }).join(' + ')) + '</div><table class="rel-tab rel-anual"><colgroup><col style="width:24%">';
                for (var j = 0; j < 12; j++) h += '<col>';
                h += '<col style="width:7%"></colgroup><thead><tr><th></th>';
                MESES_ABREV.forEach(function (m) { h += '<th class="c">' + m + '</th>'; });
                h += '<th class="n">Total</th></tr></thead><tbody><tr class="rel-total"><td>Total mensal combinado</td>';
                d.comb.forEach(function (v) { h += '<td class="c">' + num(v) + '</td>'; });
                h += '<td class="n">' + num(d.total) + '</td></tr>';
                h += '<tr><td style="font-size:8.5px;color:#475569;">Variação vs mês anterior</td>';
                d.comb.forEach(function (v, i) { h += '<td class="c" style="font-size:8px;color:#475569;">' + ((v || (i && d.comb[i - 1])) ? d.variacoes[i].replace('sem base de comparação', '–').replace('sem dados no mês', '–') : '–') + '</td>'; });
                h += '<td></td></tr></tbody></table></div>';
            }
            // resumo curto
            var r = [];
            r.push('Total geral de ' + esc(d.ano) + ': <b>' + num(d.total) + '</b> atividades.');
            if (d.setores.length > 1) {
                r.push('Participação: ' + d.setores.map(function (s) {
                    return esc(s.nome) + ' <b>' + (d.total ? (s.total * 100 / d.total).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '0,0') + '%</b> (' + num(s.total) + ')';
                }).join(' · ') + '.');
            }
            var comDados = [];
            d.comb.forEach(function (v, i) { if (v > 0) comDados.push({ i: i, v: v }); });
            if (comDados.length) {
                var mx = comDados.reduce(function (a, b) { return b.v > a.v ? b : a; });
                var mn = comDados.reduce(function (a, b) { return b.v < a.v ? b : a; });
                r.push('Mês de maior volume: <b>' + MESES[mx.i] + '</b> (' + num(mx.v) + '); menor: ' + MESES[mn.i] + ' (' + num(mn.v) + ').');
                r.push('Meses com registros: ' + comDados.length + ' · média mensal: <b>' + num(d.total / comDados.length) + '</b>.');
                var iUlt = comDados[comDados.length - 1].i;
                if (iUlt > 0) r.push(MESES[iUlt] + ' em relação a ' + MESES[iUlt - 1] + ': <b>' + d.variacoes[iUlt] + '</b>.');
                else if (/[▲▼=]/.test(d.variacoes[0])) r.push('Janeiro em relação a dezembro de ' + (parseInt(d.ano, 10) - 1) + ': <b>' + d.variacoes[0] + '</b>.');
                var partesVar = [];
                for (var iv = 0; iv <= iUlt; iv++) {
                    if (iv === 0 && !/[▲▼=]/.test(d.variacoes[0])) continue; // janeiro só com base em dezembro do ano anterior
                    partesVar.push(MESES_ABREV[iv] + ' ' + d.variacoes[iv]);
                }
                if (partesVar.length) r.push('Variação mês a mês (total): ' + partesVar.join(' · ') + '.');
            }
            d.setores.forEach(function (s) {
                var top = s.linhas.slice().sort(function (a, b) { return b.total - a.total; })[0];
                if (top && top.total) r.push('Maior volume em ' + esc(s.nome) + ': <b>' + esc(top.ativ) + '</b> (' + num(top.total) + ').');
            });
            h += '<div class="rel-resumo" style="display:block;line-height:1.5;">' + r.map(function (x) { return '<div>• ' + x + '</div>'; }).join('') + '</div>';
            h += '<div class="rel-rodape"><span>SEATE – Sistema de Gestão de Atividades</span><span>Gerado em ' + agora() + '</span></div>';

            box.style.cssText = 'position:absolute;left:0;top:0;width:' + largura + 'px;background:#fff;z-index:-1;pointer-events:none;';
            box.innerHTML = '<div class="rel-doc" style="padding:0 6px;">' + h + '</div>';
            { var _guardaPdf = document.createElement('div'); _guardaPdf.className = 'guarda-pdf'; _guardaPdf.style.cssText = 'position:fixed;left:-200000px;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;'; _guardaPdf.appendChild(box); document.body.appendChild(_guardaPdf); } // fora da tela: o html2pdf copia o conteúdo para a área invisível dele; o original não aparece mais no canto da página
            await carregarHtml2pdf();
            await salvarPdfSemBranco(html2pdf().set({
                margin: 10,
                filename: 'Dados_Estatisticos_' + d.ano + '.pdf',
                image: { type: 'jpeg', quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true, letterRendering: true, logging: false, width: largura, windowWidth: largura, scrollX: 0, scrollY: 0, x: 0, y: 0 },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
                pagebreak: { mode: ['css'], avoid: ['tr', '.rel-bloco', '.rel-cab', '.rel-resumo', '.rel-rodape'] }
            }).from(box.firstChild));
            avisar('PDF gerado com sucesso!');
        } catch (e) {
            console.error('PDF Dados Estatísticos:', e);
            avisar('Não foi possível gerar o PDF. Tente novamente.');
        } finally {
            if (box && box.parentNode) { var _gp = box.parentNode; _gp.removeChild(box); if (_gp !== document.body && _gp.parentNode) _gp.parentNode.removeChild(_gp); }
            gerandoDadosAno = false;
        }
    }

    window.exportarDadosAnoExcel = exportarDadosAnoExcel;
    window.exportarDadosAnoPDF = exportarDadosAnoPDF;

    // ---------- lembrete mensal ao gestor (uma vez por mês, neste navegador) ----------
    // A partir do dia 2, no primeiro acesso à tela Principal, aparece uma
    // mensagem no centro da tela por 30 segundos. Se o gestor clicar em
    // "Desconsidere", nada mais abre até o mês seguinte; se deixar os
    // 8 segundos passarem, abre "Relatórios Entregues" no mês anterior.
    // A cobrança começa pelo relatório de setembro/2026.
    var SEGUNDOS_LEMBRETE = 30;
    var NOME_GESTOR = 'Marcus';
    // MODO DE TESTE: o assistente também aparece ao clicar no botão
    // "Relatórios Entregues" (para visualizar). Depois de aprovado, volta a
    // false e o assistente só aparece no lembrete automático do dia 2.
    var TESTE_ASSISTENTE_NO_BOTAO = false;

    async function contarEntregas(ano, mes1) {
        var ativos = (typeof servidores !== 'undefined' && Array.isArray(servidores)) ? servidores.slice() : [];
        var r = { total: ativos.length, entregues: 0, pendentes: ativos.slice(), ok: false };
        try {
            if (typeof db === 'undefined' || !db || typeof db.from !== 'function') return r;
            var q = await db.from('relatorios_entregues').select('servidor_id, servidor_nome').eq('ano', ano).eq('mes', mes1);
            if (q.error) return r;
            var porId = {}, porNome = {};
            (q.data || []).forEach(function (e) { porId[String(e.servidor_id)] = true; porNome[e.servidor_nome] = true; });
            var pend = [], ent = 0;
            for (var i = 0; i < ativos.length; i++) {
                var id = await idServidor(ativos[i]);
                if ((id && porId[id]) || porNome[ativos[i]]) ent++; else pend.push(ativos[i]);
            }
            return { total: ativos.length, entregues: ent, pendentes: pend, ok: true };
        } catch (e) { return r; }
    }

    function montarFalas(ano, mes1, c) {
        var h = new Date().getHours();
        var saud = h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
        var periodo = MESES[mes1 - 1].toLowerCase() + '/' + ano;
        var hoje = new Date();
        var fimPrazo = new Date(ano, mes1, 5, 23, 59); // dia 5 do mês seguinte ao relatório
        var prazoTxt = hoje <= fimPrazo ? 'O prazo deles vai até o <b>dia 5</b>.' : 'O prazo terminou no <b>dia 5</b>.';
        var f = [];
        if (!c.ok) {
            f.push(saud + ', ' + NOME_GESTOR + '! Tudo bem?');
            f.push('Estou aqui para te manter informado sobre os relatórios de <b>' + periodo + '</b>.');
            f.push('Vou abrir a lista para você ver quem já enviou e quem ainda está pendente. Bom trabalho!');
            return f;
        }
        if (c.total && c.entregues >= c.total) {
            f.push(saud + ', ' + NOME_GESTOR + '! Boa notícia: <b>todos os ' + c.total + ' servidores</b> já entregaram o relatório de <b>' + periodo + '</b>. 🎉');
            f.push('Vou abrir a lista caso queira conferir. Bom trabalho!');
            return f;
        }
        f.push(saud + ', ' + NOME_GESTOR + '! Tudo bem?');
        if (!c.entregues) {
            f.push('Os relatórios de <b>' + periodo + '</b> ainda não começaram a chegar. Nenhum dos <b>' + c.total + '</b> servidores entregou até agora.');
        } else {
            f.push('Já comecei a acompanhar os relatórios de <b>' + periodo + '</b>: <b>' + c.entregues + ' de ' + c.total + '</b> servidores entregaram até agora.');
            var nomes = c.pendentes.slice(0, 3).map(esc).join(', ');
            var resto = c.pendentes.length - 3;
            f.push('Ainda ' + (c.pendentes.length === 1 ? 'falta ' : 'faltam ') + '<b>' + nomes + '</b>' + (resto > 0 ? ' e mais ' + resto : '') + '. ' + prazoTxt);
        }
        if (!c.entregues) f.push(prazoTxt + ' Vou abrir a lista para você acompanhar. Bom trabalho!');
        else f.push('Vou abrir a lista para você dar uma olhada. Bom trabalho!');
        return f;
    }

    function garantirEstiloAssistente() {
        var st = document.getElementById('estilo-lembrete-gestor');
        if (!st) {
            st = document.createElement('style');
            st.id = 'estilo-lembrete-gestor';
            st.textContent = [
                '#lembreteGestor{position:fixed;inset:0;z-index:1500;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,45,82,0.35);backdrop-filter:blur(2px);animation:lgFade .25s ease;}',
                '#lembreteGestor .lg-caixa{background:#fff;max-width:520px;width:100%;border-radius:22px;padding:22px 24px 18px;box-shadow:0 12px 40px rgba(0,0,0,.18);}',
                '#lembreteGestor .lg-topo{display:flex;align-items:center;gap:10px;margin-bottom:14px;}',
                '#lembreteGestor .lg-avatar{width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#1F4E79,#0F2D52);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;box-shadow:0 2px 6px rgba(31,78,121,.35);}',
                '#lembreteGestor .lg-nome{font-weight:700;color:#0F2D52;font-size:.95rem;}',
                '#lembreteGestor .lg-status{font-size:.75rem;color:#10B981;}',
                '#lembreteGestor .lg-balao{background:#F3F6FA;border:1px solid #E1E8F0;border-radius:4px 16px 16px 16px;padding:14px 16px;min-height:60px;}',
                '#lembreteGestor .lg-balao div{font-size:.95rem;line-height:1.55;color:#1F2937;margin:0 0 6px;}',
                '#lembreteGestor .lg-balao div:last-child{margin-bottom:0;}',
                '#lembreteGestor .lg-cursor{display:inline-block;width:7px;height:1em;background:#1F4E79;margin-left:2px;vertical-align:-2px;animation:lgPisca .8s steps(1) infinite;}',
                '#lembreteGestor .lg-pontos span{display:inline-block;width:7px;height:7px;margin-right:4px;border-radius:50%;background:#9CA3AF;animation:lgPonto 1s infinite;}',
                '#lembreteGestor .lg-pontos span:nth-child(2){animation-delay:.15s}#lembreteGestor .lg-pontos span:nth-child(3){animation-delay:.3s}',
                '#lembreteGestor .lg-barra{height:4px;background:#E5E7EB;border-radius:4px;overflow:hidden;margin:14px 0 12px;visibility:hidden;}',
                '#lembreteGestor .lg-barra div{height:100%;width:100%;background:#1F4E79;transform-origin:left;}',
                '#lembreteGestor .lg-barra.ativa{visibility:visible;}',
                '#lembreteGestor .lg-barra.ativa div{animation:lgBarra ' + SEGUNDOS_LEMBRETE + 's linear forwards;}',
                '#lembreteGestor .lg-rodape{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:.8rem;color:#6B7280;min-height:34px;}',
                '#lembreteGestor button{background:#fff;border:1px solid #9CA3AF;color:#374151;border-radius:30px;padding:8px 20px;font-weight:600;font-size:.85rem;cursor:pointer;}',
                '#lembreteGestor button:hover{background:#F3F4F6;}',
                '#lembreteGestor button.lg-principal{background:#1F4E79;border-color:#1F4E79;color:#fff;}',
                '#lembreteGestor button.lg-principal:hover{background:#0F2D52;}',
                '#lembreteGestor .lg-botoes{display:flex;gap:10px;justify-content:flex-end;width:100%;}',
                '@keyframes lgBarra{from{transform:scaleX(1)}to{transform:scaleX(0)}}',
                '@keyframes lgFade{from{opacity:0}to{opacity:1}}',
                '@keyframes lgPisca{50%{opacity:0}}',
                '@keyframes lgPonto{0%,60%,100%{transform:translateY(0);opacity:.5}30%{transform:translateY(-4px);opacity:1}}'
            ].join('\n');
            document.head.appendChild(st);
        }
    }

    function mostrarLembreteGestor(ano, mes1, aoTerminar) {
        garantirEstiloAssistente();
        var el = document.createElement('div');
        el.id = 'lembreteGestor';
        el.innerHTML = '<div class="lg-caixa" role="dialog" aria-live="polite">' +
            '<div class="lg-topo"><div class="lg-avatar">🤖</div><div><div class="lg-nome">Assistente SEATE</div><div class="lg-status">● online</div></div></div>' +
            '<div class="lg-balao" id="lgBalao"><div class="lg-pontos"><span></span><span></span><span></span></div></div>' +
            '<div class="lg-barra" id="lgBarra"><div></div></div>' +
            '<div class="lg-rodape"><span id="lgContagem"></span>' +
            '<button type="button" id="lgDesconsidere">Desconsidere</button></div></div>';
        document.body.appendChild(el);

        var terminou = false, relogio = null, timers = [];
        function fim(abrirRelatorio) {
            if (terminou) return;
            terminou = true;
            if (relogio) clearInterval(relogio);
            timers.forEach(clearTimeout);
            if (el.parentNode) el.parentNode.removeChild(el);
            if (abrirRelatorio && aoTerminar) aoTerminar();
        }
        document.getElementById('lgDesconsidere').addEventListener('click', function () { fim(false); });

        function iniciarContagem() {
            if (terminou) return;
            var resta = SEGUNDOS_LEMBRETE;
            var c = document.getElementById('lgContagem');
            document.getElementById('lgBarra').classList.add('ativa');
            c.textContent = 'Abrindo a lista em ' + resta + 's...';
            relogio = setInterval(function () {
                resta--;
                c.textContent = 'Abrindo a lista em ' + Math.max(resta, 0) + 's...';
                if (resta <= 0) fim(true);
            }, 1000);
        }

        // "digita" as falas, uma de cada vez
        function digitar(falas) {
            var balao = document.getElementById('lgBalao');
            if (!balao || terminou) return;
            balao.innerHTML = '';
            var li = 0;
            function proxima() {
                if (terminou) return;
                if (li >= falas.length) { iniciarContagem(); return; }
                var html = falas[li++];
                var tmp = document.createElement('div'); tmp.innerHTML = html;
                var texto = tmp.textContent;
                var linha = document.createElement('div');
                balao.appendChild(linha);
                var k = 0;
                (function letra() {
                    if (terminou) return;
                    k += 2;
                    linha.innerHTML = esc(texto.slice(0, k)) + '<span class="lg-cursor"></span>';
                    if (k < texto.length) timers.push(setTimeout(letra, 22));
                    else { linha.innerHTML = html; timers.push(setTimeout(proxima, 250)); }
                })();
            }
            proxima();
        }

        contarEntregas(ano, mes1).then(function (c) {
            timers.push(setTimeout(function () { digitar(montarFalas(ano, mes1, c)); }, 900));
        });
    }

    // =====================================================================
    // ATRASO NO PREENCHIMENTO (Acesso Rápido + aviso dos dias 15 e 25)
    // Dia em atraso = dia útil (seg. a sex.) do MÊS DE REFERÊNCIA, até ontem,
    // sem atividades lançadas e sem status (Folga, Férias...). Servidor com
    // 3 dias ou mais (seguidos ou não) = em atraso.
    // =====================================================================
    var MIN_DIAS_ATRASO = 3;
    var atrasosCache = null; // { chave:'AAAA-MM|AAAA-MM-DD', porServidor:{nome:dias}, lista:[nomes] }

    function isoData(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
    function mesReferencia() {
        var hoje = new Date();
        var m = (typeof mesConfigurado !== 'undefined' && !isNaN(parseInt(mesConfigurado, 10))) ? parseInt(mesConfigurado, 10) : hoje.getMonth();
        var a = (typeof anoConfigurado !== 'undefined' && !isNaN(parseInt(anoConfigurado, 10))) ? parseInt(anoConfigurado, 10) : hoje.getFullYear();
        return { ano: a, mes: m };
    }

    async function calcularAtrasos() {
        var ref = mesReferencia();
        var hoje = new Date();
        var chave = ref.ano + '-' + pad2(ref.mes + 1) + '|' + isoData(hoje);
        if (atrasosCache && atrasosCache.chave === chave && (Date.now() - atrasosCache.em) < 60000) return atrasosCache;
        var vazio = { chave: chave, ano: ref.ano, mes: ref.mes, porServidor: {}, lista: [] };
        var ativos = (typeof servidores !== 'undefined' && Array.isArray(servidores)) ? servidores.slice() : [];
        var inicio = new Date(ref.ano, ref.mes, 1);
        var fimMes = new Date(ref.ano, ref.mes + 1, 0);
        var ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
        var fim = fimMes < ontem ? fimMes : ontem;
        if (!ativos.length || typeof db === 'undefined' || !db || typeof db.from !== 'function') return vazio;
        var uteisMes = []; // todos os dias úteis do mês (para "Concluído")
        for (var dm = new Date(inicio); dm <= fimMes; dm.setDate(dm.getDate() + 1)) {
            if (dm.getDay() !== 0 && dm.getDay() !== 6) uteisMes.push(isoData(dm));
        }
        var uteis = [];
        for (var d = new Date(inicio); d <= fim; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0 && d.getDay() !== 6) uteis.push(isoData(d));
        }
        vazio.concluidos = {};
        var linhas = [];
        try {
            for (var pg = 0; pg < 50; pg++) { // lê em páginas de 1000 (limite do Supabase)
                var r = await db.from('registros').select('data, atividades, ausencia, servidores(nome)')
                    .gte('data', isoData(inicio)).lte('data', isoData(fimMes)).order('data').range(pg * 1000, pg * 1000 + 999);
                if (!r || r.error || !Array.isArray(r.data)) return vazio;
                linhas = linhas.concat(r.data);
                if (r.data.length < 1000) break;
            }
        } catch (e) { return vazio; }
        var ok = {}; // nome -> { 'AAAA-MM-DD': true }
        linhas.forEach(function (reg) {
            var nome = reg.servidores && reg.servidores.nome;
            if (!nome) return;
            var tot = 0;
            Object.keys(reg.atividades || {}).forEach(function (k) { tot += (+reg.atividades[k] || 0); });
            if (tot > 0 || String(reg.ausencia || '').trim()) {
                (ok[nome] = ok[nome] || {})[String(reg.data).slice(0, 10)] = true;
            }
        });
        var res = { chave: chave, em: Date.now(), ano: ref.ano, mes: ref.mes, porServidor: {}, lista: [], concluidos: {} };
        ativos.forEach(function (nome) {
            var feitos = ok[nome] || {};
            var n = uteis.filter(function (u) { return !feitos[u]; }).length;
            res.porServidor[nome] = n;
            if (n >= MIN_DIAS_ATRASO) res.lista.push(nome);
            // concluído = todos os dias úteis do mês com atividade ou status
            if (uteisMes.length && uteisMes.every(function (u) { return feitos[u]; })) res.concluidos[nome] = true;
        });
        atrasosCache = res;
        return res;
    }

    // ---- destaque vermelho nos cartões do "Acesso Rápido aos Registros" ----
    function aplicarDestaqueAtrasos() {
        var cont = document.getElementById('acessoRapidoLista');
        if (!cont || !atrasosCache) return;
        cont.querySelectorAll('.acesso-rapido-item').forEach(function (item) {
            var nomeEl = item.querySelector('.acesso-rapido-nome');
            var nome = nomeEl ? (nomeEl.getAttribute('title') || nomeEl.textContent) : '';
            var n = atrasosCache.porServidor[nome] || 0;
            var tag = item.querySelector('.ar-atraso-txt');
            // "Iniciado" vira "Concluído" quando todos os dias úteis do mês estão preenchidos
            var st0 = item.querySelector('.acesso-rapido-status');
            if (st0 && (st0.classList.contains('iniciado') || st0.classList.contains('ar-concluido'))) {
                var concl = !!(atrasosCache.concluidos && atrasosCache.concluidos[nome]);
                var txt0 = st0.firstChild;
                if (txt0 && txt0.nodeType === 3) txt0.nodeValue = concl ? 'Concluído' : 'Iniciado';
                st0.classList.toggle('ar-concluido', concl);
                st0.classList.toggle('iniciado', !concl);
            }
            if (n >= MIN_DIAS_ATRASO) {
                item.classList.add('ar-atraso');
                var txt = 'Em atraso (' + n + ' dia' + (n > 1 ? 's' : '') + ')';
                if (!tag) {
                    var st = item.querySelector('.acesso-rapido-status');
                    if (st) {
                        tag = document.createElement('span');
                        tag.className = 'ar-atraso-txt';
                        st.appendChild(document.createTextNode(' · '));
                        st.appendChild(tag);
                    }
                }
                if (tag && tag.textContent !== txt) tag.textContent = txt;
            } else if (item.classList.contains('ar-atraso')) {
                item.classList.remove('ar-atraso');
                if (tag) { var sep = tag.previousSibling; if (sep && sep.nodeType === 3) sep.remove(); tag.remove(); }
            }
        });
    }
    function observarAcessoRapido() {
        var cont = document.getElementById('acessoRapidoLista');
        if (!cont || cont._obsAtraso) return;
        if (!document.getElementById('estilo-atraso')) {
            var st = document.createElement('style');
            st.id = 'estilo-atraso';
            st.textContent = '.acesso-rapido-item.ar-atraso{background:#FDECEC !important;border-color:#F5A3A3 !important;}' +
                             '.acesso-rapido-item.ar-atraso .acesso-rapido-nome{color:#991B1B;}' +
                             '.ar-atraso-txt{color:#DC2626;font-weight:700;}' +
                             '.acesso-rapido-status.ar-concluido{color:#15803D;font-weight:700;}' +
                             '.ar-flash{animation:arFlash 1.2s ease 2;}' +
                             '@keyframes arFlash{0%,100%{box-shadow:none}50%{box-shadow:0 0 0 4px rgba(220,38,38,.35)}}';
            document.head.appendChild(st);
        }
        var pendente = false;
        cont._obsAtraso = new MutationObserver(function () {
            if (pendente) return;
            pendente = true;
            setTimeout(function () {
                pendente = false;
                calcularAtrasos().then(aplicarDestaqueAtrasos);
            }, 150);
        });
        cont._obsAtraso.observe(cont, { childList: true });
        calcularAtrasos().then(aplicarDestaqueAtrasos);
        // ao voltar para esta página (outra aba, botão Voltar), recalcula com os registros novos
        function recalcular() { atrasosCache = null; calcularAtrasos().then(aplicarDestaqueAtrasos); }
        window.addEventListener('pageshow', function (ev) { if (ev.persisted) recalcular(); });
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') recalcular(); });
    }

    function irParaAcessoRapido() {
        var cont = document.getElementById('acessoRapidoLista');
        if (!cont) return;
        var card = cont.closest('.card') || cont;
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        calcularAtrasos().then(function () {
            aplicarDestaqueAtrasos();
            cont.querySelectorAll('.acesso-rapido-item.ar-atraso').forEach(function (i) {
                i.classList.remove('ar-flash'); void i.offsetWidth; i.classList.add('ar-flash');
            });
        });
    }

    // ---- aviso do Assistente nos dias 15 e 25 (uma vez cada, neste navegador) ----
    function falasAtraso(a) {
        var h = new Date().getHours();
        var saud = h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
        var periodo = MESES[a.mes].toLowerCase() + '/' + a.ano;
        var n = a.lista.length;
        var nomes = a.lista.slice(0, 3).map(function (x) { return '<b>' + esc(x) + '</b>'; });
        var nomesTxt = nomes.length > 1 ? nomes.slice(0, -1).join(', ') + ' e ' + nomes[nomes.length - 1] : nomes[0];
        var f = [saud + ', ' + NOME_GESTOR + '! Tudo bem por aí?'];
        if (n === 1) {
            f.push('Dei uma conferida nos registros de <b>' + periodo + '</b> e percebi que: <b>1 membro da equipe</b> está com 3 dias úteis ou mais sem preenchimento: ' + nomesTxt + '.');
        } else {
            f.push('Dei uma conferida nos registros de <b>' + periodo + '</b> e percebi que: <b>' + n + ' membros da equipe</b> estão com 3 dias úteis ou mais sem preenchimento, ' +
                   (n > 3 ? 'entre eles ' : 'que são ') + nomesTxt + '.');
        }
        f.push('Caso queira ver a lista completa clique em <b>VERIFICAR</b>. Se preferir deixar para depois basta clicar em <b>SAIR</b> e acessar depois a área de <b>Acesso Rápido aos Registros</b>. Bom trabalho!');
        return f;
    }

    function mostrarAvisoAtraso(a) {
        garantirEstiloAssistente();
        var el = document.createElement('div');
        el.id = 'lembreteGestor';
        el.innerHTML = '<div class="lg-caixa" role="dialog" aria-live="polite">' +
            '<div class="lg-topo"><div class="lg-avatar">🤖</div><div><div class="lg-nome">Assistente SEATE</div><div class="lg-status">● online</div></div></div>' +
            '<div class="lg-balao" id="lgBalao"><div class="lg-pontos"><span></span><span></span><span></span></div></div>' +
            '<div class="lg-rodape" style="margin-top:14px;"><div class="lg-botoes">' +
            '<button type="button" id="lgSair">SAIR</button>' +
            '<button type="button" class="lg-principal" id="lgVerificar">VERIFICAR</button></div></div></div>';
        document.body.appendChild(el);
        var terminou = false, timers = [];
        function fim(verificar) {
            if (terminou) return;
            terminou = true;
            timers.forEach(clearTimeout);
            if (el.parentNode) el.parentNode.removeChild(el);
            if (verificar) setTimeout(irParaAcessoRapido, 100);
        }
        document.getElementById('lgSair').addEventListener('click', function () { fim(false); });
        document.getElementById('lgVerificar').addEventListener('click', function () { fim(true); });
        var falas = falasAtraso(a);
        timers.push(setTimeout(function () {
            var balao = document.getElementById('lgBalao');
            if (!balao || terminou) return;
            balao.innerHTML = '';
            var li = 0;
            (function proxima() {
                if (terminou || li >= falas.length) return;
                var html = falas[li++];
                var tmp = document.createElement('div'); tmp.innerHTML = html;
                var texto = tmp.textContent, k = 0;
                var linha = document.createElement('div');
                balao.appendChild(linha);
                (function letra() {
                    if (terminou) return;
                    k += 2;
                    linha.innerHTML = esc(texto.slice(0, k)) + '<span class="lg-cursor"></span>';
                    if (k < texto.length) timers.push(setTimeout(letra, 22));
                    else { linha.innerHTML = html; timers.push(setTimeout(proxima, 250)); }
                })();
            })();
        }, 900));
    }

    async function verificarAvisoAtraso() {
        var hoje = new Date();
        var dia = hoje.getDate();
        if (dia < 15) return false;
        var chave = 'seate_aviso_atraso_' + hoje.getFullYear() + '-' + pad2(hoje.getMonth() + 1) + (dia >= 25 ? '-25' : '-15');
        try { if (localStorage.getItem(chave)) return false; } catch (e) { return false; }
        var a = await calcularAtrasos();
        if (!a.lista.length) return false; // ninguém em atraso: não incomoda
        try { localStorage.setItem(chave, '1'); } catch (e) {}
        mostrarAvisoAtraso(a);
        return true;
    }

    // ---- lembrete do Assistente: Backup Geral atrasado ----
    // A data do último Backup Geral fica guardada neste navegador (gravada
    // pela tela Estatística ao gerar o backup). Se passou de 7 dias (ou se
    // nunca foi feito aqui), o Assistente avisa o gestor, no máximo 1 vez por dia.
    var DIAS_LEMBRETE_BACKUP = 7;
    function falasBackup(ultimo) {
        var h = new Date().getHours();
        var saud = h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
        var f = [saud + ', ' + NOME_GESTOR + '! Tudo bem por aí?'];
        if (!ultimo) {
            f.push('Não encontrei nenhum <b>Backup Geral</b> feito neste computador. O backup guarda uma cópia de todos os números do sistema, para o caso de algum problema com o banco de dados.');
        } else {
            var dias = Math.floor((new Date() - ultimo) / 86400000);
            var dataTxt = pad2(ultimo.getDate()) + '/' + pad2(ultimo.getMonth() + 1) + '/' + ultimo.getFullYear();
            f.push('O último <b>Backup Geral</b> foi feito há <b>' + dias + ' dias</b> (' + dataTxt + '). Recomendo fazer um novo para manter a cópia de segurança em dia.');
        }
        f.push('Clique em <b>FAZER BACKUP</b> para ir até a tela Estatística. Se preferir deixar para depois, basta clicar em <b>SAIR</b>. Bom trabalho!');
        return f;
    }
    function mostrarLembreteBackup(ultimo) {
        garantirEstiloAssistente();
        var el = document.createElement('div');
        el.id = 'lembreteGestor';
        el.innerHTML = '<div class="lg-caixa" role="dialog" aria-live="polite">' +
            '<div class="lg-topo"><div class="lg-avatar">🤖</div><div><div class="lg-nome">Assistente SEATE</div><div class="lg-status">● online</div></div></div>' +
            '<div class="lg-balao" id="lgBalao"><div class="lg-pontos"><span></span><span></span><span></span></div></div>' +
            '<div class="lg-rodape" style="margin-top:14px;"><div class="lg-botoes">' +
            '<button type="button" id="lgSair">SAIR</button>' +
            '<button type="button" class="lg-principal" id="lgBackup">FAZER BACKUP</button></div></div></div>';
        document.body.appendChild(el);
        var terminou = false, timers = [];
        function fim(irBackup) {
            if (terminou) return;
            terminou = true;
            timers.forEach(clearTimeout);
            if (el.parentNode) el.parentNode.removeChild(el);
            if (irBackup) location.href = 'estatistica.html#backup';
        }
        document.getElementById('lgSair').addEventListener('click', function () { fim(false); });
        document.getElementById('lgBackup').addEventListener('click', function () { fim(true); });
        var falas = falasBackup(ultimo);
        timers.push(setTimeout(function () {
            var balao = document.getElementById('lgBalao');
            if (!balao || terminou) return;
            balao.innerHTML = '';
            var li = 0;
            (function proxima() {
                if (terminou || li >= falas.length) return;
                var html = falas[li++];
                var tmp = document.createElement('div'); tmp.innerHTML = html;
                var texto = tmp.textContent, k = 0;
                var linha = document.createElement('div');
                balao.appendChild(linha);
                (function letra() {
                    if (terminou) return;
                    k += 2;
                    linha.innerHTML = esc(texto.slice(0, k)) + '<span class="lg-cursor"></span>';
                    if (k < texto.length) timers.push(setTimeout(letra, 22));
                    else { linha.innerHTML = html; timers.push(setTimeout(proxima, 250)); }
                })();
            })();
        }, 900));
    }
    function verificarLembreteBackup() {
        var hoje = new Date();
        var chaveDia = 'seate_lembrete_backup_' + hoje.getFullYear() + '-' + pad2(hoje.getMonth() + 1) + '-' + pad2(hoje.getDate());
        var ultimo = null;
        try {
            if (localStorage.getItem(chaveDia)) return false;
            var v = localStorage.getItem('seate_ultimo_backup');
            if (v) { var d = new Date(v); if (!isNaN(d)) ultimo = d; }
        } catch (e) { return false; }
        if (ultimo && (hoje - ultimo) < DIAS_LEMBRETE_BACKUP * 86400000) return false;
        try { localStorage.setItem(chaveDia, '1'); } catch (e) {}
        mostrarLembreteBackup(ultimo);
        return true;
    }

    function verificarAberturaAutomatica() {
        var hoje = new Date();
        if (hoje.getDate() < 2) return false;
        var ref = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
        if (ref < new Date(2026, 8, 1)) return false;
        var chave = 'seate_entregues_auto_' + hoje.getFullYear() + '-' + pad2(hoje.getMonth() + 1);
        try { if (localStorage.getItem(chave)) return false; } catch (e) { return false; }
        try { localStorage.setItem(chave, '1'); } catch (e) {}
        mostrarLembreteGestor(ref.getFullYear(), ref.getMonth() + 1, function () { abrirRelatoriosEntregues(ref.getFullYear(), ref.getMonth()); });
        return true;
    }
    // espera o gestor entrar (login) e a lista de servidores carregar
    (function aguardarPrincipal() {
        if (!document.getElementById('acessoRapidoLista')) return; // só na tela Principal
        var tentativas = 0;
        var t = setInterval(function () {
            tentativas++;
            var login = document.getElementById('modalLogin');
            var app = document.getElementById('appContainer');
            var logado = (!login || getComputedStyle(login).display === 'none') && !(app && app.classList.contains('app-blur'));
            var prontos = typeof servidores !== 'undefined' && Array.isArray(servidores) && servidores.length > 0;
            if (logado && prontos) {
                clearInterval(t);
                observarAcessoRapido();
                setTimeout(function () {
                    // um assistente por vez: se o lembrete do dia 2 apareceu,
                    // o aviso de atraso fica para o próximo acesso
                    // e o lembrete de backup só aparece se nenhum outro apareceu
                    if (!verificarAberturaAutomatica()) {
                        verificarAvisoAtraso().then(function (mostrou) { if (!mostrou) verificarLembreteBackup(); });
                    }
                }, 800);
            }
            else if (tentativas > 600) clearInterval(t); // desiste após ~10 min
        }, 1000);
    })();

    // botão "Relatórios Entregues": em MODO DE TESTE mostra antes o assistente
    // (sobre o mês que a lista vai abrir); fora do teste abre direto.
    function botaoRelatoriosEntregues() {
        if (!TESTE_ASSISTENTE_NO_BOTAO) { abrirRelatoriosEntregues(); return; }
        var hoje = new Date();
        var mesRef = (typeof mesConfigurado !== 'undefined' && !isNaN(parseInt(mesConfigurado, 10))) ? parseInt(mesConfigurado, 10) : hoje.getMonth();
        var anoRef = (typeof anoConfigurado !== 'undefined' && !isNaN(parseInt(anoConfigurado, 10))) ? parseInt(anoConfigurado, 10) : hoje.getFullYear();
        mostrarLembreteGestor(anoRef, mesRef + 1, function () { abrirRelatoriosEntregues(); });
    }
    window.botaoRelatoriosEntregues = botaoRelatoriosEntregues;
    window._atrasos = { calcular: calcularAtrasos, verificar: verificarAvisoAtraso, mostrar: mostrarAvisoAtraso, backup: verificarLembreteBackup }; // (testes)
    window.abrirRelatoriosEntregues = abrirRelatoriosEntregues;
    // =====================================================================
    // STATUS EM LOTE (botão "Status" na tabela de Status dos Servidores)
    // =====================================================================
    // Para servidores isentos de alimentar o registro: coloca um status
    // (Folga, Férias, ...) em todos os dias úteis VAZIOS de um período do
    // mês — dias com lançamentos ou com outro status ficam intactos — e,
    // se marcado, entrega o relatório do mês em nome do servidor (conta para
    // o avanço automático do mês de referência). Também permite remover o
    // status aplicado, para corrigir um engano.
    var STATUS_LOTE = [['', 'Ativo'], ['Ausente', 'Ausente'], ['Liberado', 'Liberado'], ['Folga', 'Folga'], ['Atestado', 'Atestado'], ['Ferias', 'Férias'], ['Feriado', 'Feriado'], ['Recesso', 'Recesso']];
    var NOMES_MES_ST = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
    function p2(n) { return String(n).padStart(2, '0'); }
    function totalAtiv(reg) {
        var t = 0;
        Object.keys((reg && reg.atividades) || {}).forEach(function (k) { t += (+reg.atividades[k] || 0); });
        return t;
    }
    function estiloStatusLote() {
        if (document.getElementById('estilo-status-lote')) return;
        var st = document.createElement('style');
        st.id = 'estilo-status-lote';
        st.textContent =
            '.btn-status-lote{background:transparent;border:1px solid var(--azul-institucional);border-radius:20px;padding:4px 14px;color:#000;font-weight:600;font-size:.7rem;cursor:pointer;transition:.2s;margin:0 4px 0 0;white-space:nowrap;}' +
            '.btn-status-lote:hover{background:var(--azul-institucional);color:var(--branco);}' +
            '@media (max-width:768px){.acoes-cell .btn-status-lote{padding:3px 8px;font-size:.6rem;}}' +
            '#stsFundo{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px;}' +
            '#stsFundo .sts-caixa{background:#fff;border-radius:16px;max-width:540px;width:100%;max-height:92vh;overflow:auto;box-shadow:0 20px 50px rgba(0,0,0,.3);padding:20px 22px;font-size:14px;color:#1F2937;line-height:1.5;}' +
            '#stsFundo h3{margin:0 0 2px;font-size:18px;color:#0B2A4A;}' +
            '#stsFundo .sts-sub{color:#6B7280;font-size:13px;margin-bottom:14px;}' +
            '#stsFundo .sts-grade{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;}' +
            '#stsFundo label{display:block;font-size:12px;font-weight:600;color:#374151;margin-bottom:3px;}' +
            '#stsFundo select,#stsFundo input[type=number]{width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid #CBD5E1;border-radius:8px;font-size:14px;background:#fff;}' +
            '#stsFundo .sts-acao{display:flex;gap:16px;margin:12px 0 4px;flex-wrap:wrap;font-size:13px;}' +
            '#stsFundo .sts-acao label{display:flex;gap:6px;align-items:center;font-weight:600;margin:0;cursor:pointer;}' +
            '#stsFundo .sts-previa{background:#F3F6FA;border:1px solid #DDE4EE;border-radius:10px;padding:10px 12px;margin-top:12px;font-size:13px;}' +
            '#stsFundo .sts-entregar{display:flex;gap:8px;align-items:flex-start;margin-top:12px;font-size:13px;}' +
            '#stsFundo .sts-entregar label{font-weight:500;font-size:13px;margin:0;cursor:pointer;}' +
            '#stsFundo .sts-msg{margin-top:10px;font-size:13px;border-radius:10px;padding:8px 12px;display:none;}' +
            '#stsFundo .sts-msg.ok{display:block;background:#ECFDF5;border:1px solid #6EE7B7;color:#065F46;}' +
            '#stsFundo .sts-msg.erro{display:block;background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;}' +
            '#stsFundo .sts-botoes{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:16px;}' +
            '#stsFundo .sts-botoes button{border:none;border-radius:8px;padding:9px 16px;font-weight:700;font-size:13px;cursor:pointer;}' +
            '#stsFundo .b-fechar{background:#E5E7EB;color:#374151;}' +
            '#stsFundo .b-aplicar{background:#1D4ED8;color:#fff;}' +
            '#stsFundo .b-aplicar.remover{background:#DC2626;}' +
            '#stsFundo button:disabled{opacity:.45;cursor:not-allowed;}' +
            '@media (max-width:480px){#stsFundo .sts-grade{grid-template-columns:1fr;}}';
        document.head.appendChild(st);
    }

    async function abrirStatusServidor(nome) {
        estiloStatusLote();
        if (typeof supabaseDisponivel !== 'undefined' && !supabaseDisponivel) { if (typeof feedback === 'function') feedback('Sem conexão com o servidor.'); return; }
        var antigo = document.getElementById('stsFundo'); if (antigo) antigo.remove();
        var hoje = new Date();
        var mesRef = (typeof mesConfigurado !== 'undefined' && !isNaN(parseInt(mesConfigurado, 10))) ? parseInt(mesConfigurado, 10) : hoje.getMonth();
        var anoRef = (typeof anoConfigurado !== 'undefined' && !isNaN(parseInt(anoConfigurado, 10))) ? parseInt(anoConfigurado, 10) : hoje.getFullYear();
        var fundo = document.createElement('div');
        fundo.id = 'stsFundo';
        fundo.innerHTML = '<div class="sts-caixa" role="dialog" aria-modal="true">' +
            '<h3 id="stsTitulo">Status em lote — ' + esc(nome) + '</h3>' +
            '<div class="sts-sub">Coloca um status nos dias úteis do período que <b>não têm lançamentos</b> (vazios ou com outro status). Dias com lançamentos não são alterados. A entrega do relatório é opcional.</div>' +
            '<div class="sts-grade">' +
                '<div><label>Mês</label><select id="stsMes">' + NOMES_MES_ST.map(function (m, i) { return '<option value="' + i + '">' + m + '</option>'; }).join('') + '</select></div>' +
                '<div><label>Ano</label><input type="number" id="stsAno" min="2026" max="2100"></div>' +
                '<div><label>Status</label><select id="stsStatus">' + STATUS_LOTE.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select></div>' +
                '<div><label>Período (dias)</label><div style="display:flex;gap:6px;align-items:center;"><select id="stsDe"></select><span>a</span><select id="stsAte"></select></div></div>' +
            '</div>' +
            '<div class="sts-acao"><label><input type="radio" name="stsAcao" value="aplicar" checked> Aplicar status</label><label><input type="radio" name="stsAcao" value="remover"> Remover este status</label>' +
                '<label title="Ex.: feriado — o mesmo status e período para todos os servidores de uma vez"><input type="checkbox" id="stsTodos"> Todos os servidores</label></div>' +
            '<div class="sts-previa" id="stsPrevia">Calculando...</div>' +
            '<div class="sts-entregar" id="stsEntregarBox"><input type="checkbox" id="stsEntregar"><label for="stsEntregar">Entregar o relatório do mês em nome do servidor (conta para o avanço automático do mês de referência)</label></div>' +
            '<div class="sts-msg" id="stsMsg"></div>' +
            '<div class="sts-botoes"><button type="button" class="b-fechar" id="stsFechar">Fechar</button><button type="button" class="b-aplicar" id="stsAplicar" disabled>Aplicar</button></div>' +
            '</div>';
        document.body.appendChild(fundo);
        var $ = function (id) { return document.getElementById(id); };
        $('stsMes').value = mesRef; $('stsAno').value = anoRef; $('stsStatus').value = 'Folga';
        $('stsFechar').onclick = function () { fundo.remove(); };
        fundo.addEventListener('click', function (e) { if (e.target === fundo) fundo.remove(); });

        // registros já carregados, por servidor (o da linha agora; os demais
        // só se o gestor marcar "Todos os servidores")
        var registrosPor = {};
        var registros = null;
        try { registros = await dbCarregarRegistros(nome); } catch (e) { registros = null; }
        if (registros === null) { $('stsPrevia').textContent = 'Não foi possível carregar os registros deste servidor. Verifique a conexão e tente novamente.'; return; }
        registrosPor[nome] = registros;
        var falhaCarga = [];   // servidores cujos registros não carregaram (modo "todos")
        var carregandoTodos = false;

        function todosMarcado() { return !!($('stsTodos') && $('stsTodos').checked); }
        function nomesAlvo() {
            if (!todosMarcado()) return [nome];
            var lista = (typeof servidores !== 'undefined' && Array.isArray(servidores) && servidores.length) ? servidores.slice() : [nome];
            return lista;
        }

        function preencherDias() {
            var m = +$('stsMes').value, a = +$('stsAno').value || anoRef;
            var ult = new Date(a, m + 1, 0).getDate();
            var de = +$('stsDe').value || 1, ate = +$('stsAte').value || ult;
            var opts = ''; for (var d = 1; d <= ult; d++) opts += '<option value="' + d + '">' + d + '</option>';
            $('stsDe').innerHTML = opts; $('stsAte').innerHTML = opts;
            $('stsDe').value = Math.min(de, ult); $('stsAte').value = Math.min(ate, ult);
        }
        // plano de UM servidor (mesmas regras de sempre)
        function planoServidor(regs, base) {
            var alvo = [], comLanc = 0, outroStatus = 0, jaTem = 0, vazios = 0;
            for (var d = base.de; d <= base.ate; d++) {
                var dt = new Date(base.a, base.m, d);
                if (dt.getDay() === 0 || dt.getDay() === 6) continue;
                var iso = base.a + '-' + p2(base.m + 1) + '-' + p2(d);
                var reg = regs[iso];
                var aus = reg ? String(reg.ausencia || '').trim() : '';
                var tot = totalAtiv(reg);
                if (base.remover) {
                    if (base.status && aus === base.status && tot === 0) alvo.push(iso); // (com "Ativo" não há o que remover)
                } else if (tot > 0) comLanc++;
                else if (!base.status) { if (aus) { outroStatus++; alvo.push(iso); } else jaTem++; } // "Ativo": tira o status
                else if (aus === base.status) jaTem++;
                else if (aus) { outroStatus++; alvo.push(iso); } // troca de status (sem lançamentos): nada é apagado
                else { vazios++; alvo.push(iso); }
            }
            return { alvo: alvo, comLanc: comLanc, outroStatus: outroStatus, jaTem: jaTem, vazios: vazios };
        }
        // plano do servidor da linha ou de todos (somado)
        function plano() {
            var m = +$('stsMes').value, a = +$('stsAno').value;
            var de = +$('stsDe').value, ate = +$('stsAte').value;
            if (de > ate) { var t = de; de = ate; ate = t; }
            var base = { m: m, a: a, de: de, ate: ate, status: $('stsStatus').value,
                         remover: document.querySelector('input[name="stsAcao"]:checked').value === 'remover' };
            var p = { m: m, a: a, de: de, ate: ate, status: base.status, remover: base.remover, todos: todosMarcado(),
                      porServidor: [], alvo: [], comLanc: 0, outroStatus: 0, jaTem: 0, vazios: 0, servidoresComAlvo: 0 };
            nomesAlvo().forEach(function (n) {
                var regs = registrosPor[n];
                if (!regs) return; // não carregou (avisado na prévia)
                var ps = planoServidor(regs, base);
                p.porServidor.push({ nome: n, alvo: ps.alvo });
                ps.alvo.forEach(function (iso) { p.alvo.push({ nome: n, iso: iso }); });
                p.comLanc += ps.comLanc; p.outroStatus += ps.outroStatus; p.jaTem += ps.jaTem; p.vazios += ps.vazios;
                if (ps.alvo.length) p.servidoresComAlvo++;
            });
            return p;
        }
        function rotuloStatus(v) { var o = STATUS_LOTE.filter(function (x) { return x[0] === v; })[0]; return o ? o[1] : v; }
        function atualizarPrevia() {
            if (carregandoTodos) return;
            var p = plano();
            var periodo = p2(p.de) + ' a ' + p2(p.ate) + '/' + p2(p.m + 1) + '/' + p.a;
            var emQuem = p.todos ? ' em <b>' + p.servidoresComAlvo + '</b> de ' + nomesAlvo().length + ' servidor(es)' : '';
            var h;
            if (p.remover) {
                h = '<b>' + p.alvo.length + '</b> dia(s) útil(eis) com o status <b>' + esc(rotuloStatus(p.status)) + '</b> (sem lançamentos) voltarão a ficar vazios' + emQuem + ' — período ' + periodo + '.';
            } else {
                var det = [];
                if (p.vazios) det.push(p.vazios + ' vazio(s)');
                if (!p.status) { det = []; if (p.outroStatus) det.push(p.outroStatus + ' saindo de outro status'); }
                if (p.outroStatus && p.status) det.push(p.outroStatus + ' trocando de outro status');
                h = '<b>' + p.alvo.length + '</b> dia(s) útil(eis) receberão <b>' + esc(rotuloStatus(p.status)) + '</b>' + (det.length ? ' (' + det.join(' + ') + ')' : '') + emQuem + ' — período ' + periodo + '.';
                var ex = [];
                if (p.comLanc) ex.push(p.comLanc + ' com lançamentos');
                if (p.jaTem) ex.push(p.jaTem + ' já com ' + esc(rotuloStatus(p.status)));
                if (ex.length) h += '<br>Não serão alterados: ' + ex.join(', ') + '.';
                if (!p.status && p.alvo.length) h += '<br><i>Esses dias voltam a ficar em aberto para ' + (p.todos ? 'os servidores preencherem' : 'o servidor preencher') + '.</i>';
                if (!p.alvo.length && (!p.status || p.todos || !$('stsEntregar').checked)) {
                    h += (p.jaTem && !p.comLanc)
                        ? '<br><b>Todos os dias úteis do período já estão com ' + esc(rotuloStatus(p.status)) + ' — nada a alterar.</b>'
                        : '<br><b>Nada a alterar: os dias úteis do período já têm lançamentos ou já estão com ' + esc(rotuloStatus(p.status)) + '.</b>';
                }
            }
            if (p.todos && falhaCarga.length) h += '<br><span style="color:#B91C1C;">Não foi possível carregar os registros de: ' + falhaCarga.map(esc).join(', ') + ' — esses servidores ficam de fora. Feche e abra de novo para tentar outra vez.</span>';
            $('stsPrevia').innerHTML = h;
            // entrega do relatório: só para um servidor por vez (nunca para todos de uma vez)
            $('stsEntregarBox').style.display = (p.remover || !p.status || p.todos) ? 'none' : ''; // "Ativo" deixa dias a preencher: não há o que entregar
            var b = $('stsAplicar');
            b.textContent = p.remover ? 'Remover status' : 'Aplicar';
            b.classList.toggle('remover', p.remover);
            b.disabled = !p.alvo.length && (p.remover || !p.status || p.todos || !$('stsEntregar').checked);
        }
        async function aoMarcarTodos() {
            var todos = todosMarcado();
            $('stsTitulo').textContent = 'Status em lote — ' + (todos ? 'Todos os servidores' : nome);
            if (todos) {
                $('stsEntregar').checked = false; // a entrega é sempre servidor por servidor
                var faltam = nomesAlvo().filter(function (n) { return !registrosPor[n]; });
                if (faltam.length) {
                    carregandoTodos = true;
                    $('stsAplicar').disabled = true;
                    $('stsPrevia').textContent = 'Carregando os registros de ' + faltam.length + ' servidor(es)...';
                    var res = await Promise.all(faltam.map(function (n) {
                        return Promise.resolve(dbCarregarRegistros(n)).catch(function () { return null; });
                    }));
                    falhaCarga = [];
                    faltam.forEach(function (n, i) { if (res[i] === null || res[i] === undefined) falhaCarga.push(n); else registrosPor[n] = res[i]; });
                    carregandoTodos = false;
                }
            }
            atualizarPrevia();
        }
        preencherDias(); $('stsDe').value = 1; $('stsAte').value = new Date(anoRef, mesRef + 1, 0).getDate();
        ['stsMes', 'stsAno'].forEach(function (id) { $(id).onchange = function () { $('stsDe').value = 1; $('stsAte').value = 31; preencherDias(); $('stsAte').value = new Date(+$('stsAno').value, +$('stsMes').value + 1, 0).getDate(); atualizarPrevia(); }; });
        ['stsStatus', 'stsDe', 'stsAte', 'stsEntregar'].forEach(function (id) { $(id).onchange = atualizarPrevia; });
        $('stsTodos').onchange = aoMarcarTodos;
        document.querySelectorAll('input[name="stsAcao"]').forEach(function (r) { r.onchange = atualizarPrevia; });
        atualizarPrevia();

        $('stsAplicar').onclick = async function () {
            if (carregandoTodos) return;
            var p = plano();
            var b = this; b.disabled = true; $('stsFechar').disabled = true; $('stsTodos').disabled = true;
            var msg = $('stsMsg'); msg.className = 'sts-msg'; msg.textContent = '';
            var falhas = 0, feitos = 0, servidoresFeitos = {}, servidoresFalha = {};
            for (var i = 0; i < p.alvo.length; i++) {
                b.textContent = (p.remover ? 'Removendo ' : 'Aplicando ') + (i + 1) + '/' + p.alvo.length + '...';
                var quem = p.alvo[i].nome, iso = p.alvo[i].iso, ok = false;
                var regs = registrosPor[quem];
                var ativExist = (regs[iso] && regs[iso].atividades) || {};
                var ficaVazio = p.remover || (!p.status && !Object.keys(ativExist).length);
                try {
                    if (ficaVazio) ok = await dbExcluirRegistroDia(quem, iso);
                    else ok = await dbSalvarRegistroDia(quem, iso, ativExist, p.status);
                } catch (e) { ok = false; }
                if (ok) {
                    feitos++; servidoresFeitos[quem] = true;
                    if (ficaVazio) delete regs[iso];
                    else regs[iso] = { atividades: ativExist, ausencia: p.status };
                } else { falhas++; servidoresFalha[quem] = true; }
            }
            var nServ = Object.keys(servidoresFeitos).length;
            var texto = (p.remover ? 'Status removido de ' : 'Status aplicado em ') + feitos + ' dia(s)' + (p.todos ? ' de ' + nServ + ' servidor(es)' : '') + '.';
            var erro = falhas > 0;
            if (falhas) {
                texto += ' ' + falhas + ' dia(s) não puderam ser gravados' +
                         (p.todos ? ' (' + Object.keys(servidoresFalha).map(esc).join(', ') + ')' : '') +
                         ' — verifique a conexão e tente de novo.';
            }
            if (!p.todos && !p.remover && p.status && !falhas && $('stsEntregar').checked) {
                b.textContent = 'Entregando relatório...';
                try {
                    var r = await db.rpc('entregar_relatorio', { p_servidor: nome, p_ano: p.a, p_mes: p.m + 1 });
                    if (r.error) throw r.error;
                    var envios = r.data && r.data.envios ? r.data.envios : 1;
                    texto += ' Relatório de ' + NOMES_MES_ST[p.m] + '/' + p.a + ' entregue em nome do servidor' + (envios > 1 ? ' (atualizado)' : '') + '.';
                } catch (e) {
                    erro = true;
                    var em = (e && e.message) || '';
                    var mp = /DIAS_PENDENTES:([0-9,\-]+)/.exec(em);
                    if (mp) {
                        var dias = mp[1].split(',').filter(Boolean).map(function (x) { return x.slice(8, 10) + '/' + x.slice(5, 7); });
                        texto += ' O relatório NÃO foi entregue: ainda há dias úteis sem lançamento nem status (' + dias.join(', ') + ').';
                    } else if (/futuro/i.test(em)) {
                        texto += ' O relatório NÃO foi entregue: não é possível entregar relatório de mês futuro.';
                    } else {
                        texto += ' O relatório NÃO foi entregue (' + esc(em || 'erro desconhecido') + ').';
                    }
                }
            }
            msg.className = 'sts-msg ' + (erro ? 'erro' : 'ok');
            msg.innerHTML = texto;
            $('stsFechar').disabled = false; $('stsTodos').disabled = false;
            atualizarPrevia();
            try { if (typeof renderizarAcessoRapido === 'function') renderizarAcessoRapido(); } catch (e2) {}
        };
    }
    window.abrirStatusServidor = abrirStatusServidor;
    window.abrirRelatorioServidor = abrirRelatorioServidor;
    // expostas para testes
    window._relatorioServidor = { montarMensal: montarMensal, montarAnual: montarAnual, htmlRelatorio: htmlRelatorio };

    injetarEstilos();
    estiloStatusLote();

    // ---------------- PDF sem páginas em branco no final ----------------
    // A ferramenta de PDF fatia uma imagem longa do relatório em páginas A4;
    // quando a imagem passa um pouquinho da última página, sobra uma página
    // só com espaço em branco. Aqui, antes de salvar, conferimos as últimas
    // páginas pixel a pixel e removemos as que estão totalmente brancas.
    // Página "em branco" = sem nada impresso, ou só com um resto finíssimo do
    // fatiamento (a borda de uma tabela ou uma sombra que passou da página
    // anterior: no máximo 8 linhas de pixels com alguma marca, menos que uma
    // linha de texto). Página com qualquer texto nunca é considerada em branco.
    function fatiaEmBranco(ctx, largura, y0, altura) {
        var dados = ctx.getImageData(0, y0, largura, altura).data;
        var linhasComMarca = 0;
        for (var y = 0; y < altura; y++) {
            var base = y * largura * 4;
            for (var x = 0; x < largura; x += 3) {
                var i = base + x * 4;
                if (dados[i] < 245 || dados[i + 1] < 245 || dados[i + 2] < 245) {
                    if (++linhasComMarca > 8) return false;
                    break;
                }
            }
        }
        return true;
    }
    async function salvarPdfSemBranco(worker) {
        var pdf = await worker.toPdf().get('pdf');
        try {
            var canvas = await worker.get('canvas');
            var pageSize = await worker.get('pageSize');
            var pxPagina = Math.floor(canvas.width * pageSize.inner.ratio);
            var ctx = canvas.getContext('2d');
            for (var p = pdf.internal.getNumberOfPages() - 1; p >= 1; p--) {
                var y0 = p * pxPagina;
                var alt = Math.min(pxPagina, canvas.height - y0);
                if (alt > 0 && !fatiaEmBranco(ctx, canvas.width, y0, alt)) break;
                pdf.deletePage(p + 1);
            }
        } catch (e) { console.warn('Verificação de páginas em branco:', e && e.message); }
        pdf.save((worker.opt && worker.opt.filename) || 'relatorio.pdf');
    }

    window._salvarPdfSemBranco = salvarPdfSemBranco; // (usado nos testes)
})();
