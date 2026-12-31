// Mais: a porta para todas as telas que saíram do menu. Nada foi apagado: está tudo aqui.
import { api } from '../api.js';
import { h, icone, plural } from '../ui.js';

const ITENS = [
  { id: 'hoje', nome: 'Treino pelo app', desc: 'Treino do dia, dia mínimo, treino livre e só revisões, com cronômetro.', icone: 'hoje' },
  { id: 'caderno', nome: 'Caderno', desc: 'Erros com onde quebrou e reflexo, histórico para corrigir, flashcards, lacunas e favoritas.', icone: 'caderno' },
  { id: 'ideias', nome: 'Ideias', desc: 'Todas as ideias, por área e tema. É aqui que se edita o mapa.', icone: 'ideia' },
  { id: 'protocolos', nome: 'Protocolos', desc: 'O como: passo a passo do que funciona, do geral para o específico.', icone: 'protocolo' },
  { id: 'simulado', nome: 'Simulado', desc: 'Prova inteira em modo prova, 2h30 corridas.', icone: 'simulado' },
  { id: 'config', nome: 'Configurações', desc: 'Importar do chat, resumo da semana, intervalos, data da prova, tema e cópias de segurança.', icone: 'config' }
];

export async function mostrar(principal) {
  let lat = null;
  try { lat = await api.get('/api/lateral'); } catch (e) { /* os avisos são só um extra */ }
  const aviso = (id) => {
    if (!lat) return null;
    if (id === 'caderno') {
      const pend = lat.analisar + lat.incompletos;
      return pend ? h('span', { class: 'chip chip-erro' }, plural(pend, 'pendência', 'pendências')) : null;
    }
    if (id === 'simulado' && lat.simuladoEmAndamento) return h('span', { class: 'chip chip-simulado' }, 'em andamento');
    return null;
  };
  principal.replaceChildren(h('div', { class: 'principal-estreita' },
    h('div', { class: 'topo' },
      h('div', null, h('h1', null, 'Mais'), h('div', { class: 'sub' }, 'Todo o resto do app. Nada foi apagado: só saiu do menu.'))),
    h('div', { class: 'mais-grade' }, ITENS.map((it) => h('a', { class: 'folha mais-cartao', href: `#/${it.id}` },
      h('span', { class: 'mais-icone' }, icone(it.icone)),
      h('span', { class: 'mais-txt' },
        h('span', { class: 'mais-nome' }, it.nome, aviso(it.id)),
        h('span', { class: 'mais-desc' }, it.desc)))))));
  return null;
}
