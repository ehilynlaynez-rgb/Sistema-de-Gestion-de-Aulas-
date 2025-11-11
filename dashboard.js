
document.addEventListener('DOMContentLoaded', async () => {
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const role = user.role || user.rol;
  const name = user.name || user.nombre;
  if(!user || !role){
    location.href = '/';
    return;
  }
  const who = document.getElementById('who');
  if(who) who.textContent = `${name} · ${role}`;
  const logout = document.getElementById('logout');
  if(logout) logout.onclick = () => { localStorage.clear(); location.href = '/'; };

  const res = await fetch('/api/aulas');
  const aulas = await res.json();

  const container = document.getElementById('aulasContainer');
  container.innerHTML = aulas.map(a => `
    <div class="aula-card cursor-pointer border border-slate-700 rounded-xl p-4 hover:bg-slate-800/50 transition" data-id="${a.id}">
      <h3 class="font-semibold">${a.nombre}</h3>
      <p class="text-sm text-slate-400">${a.modulo}</p>
      <p class="${a.estado === 'Libre' ? 'text-emerald-400':'text-rose-400'} mt-1">${a.estado}</p>
    </div>
  `).join('');

  container.querySelectorAll('.aula-card').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-id');
      location.href = '/room.html?id=' + id;
    });
  });
});
