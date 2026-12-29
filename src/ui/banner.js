api.on('guests', names => { document.getElementById('who').textContent = names.length > 1 ? `${names.length} ordinateurs contrôlent ce PC` : `${names[0]} contrôle cet ordinateur`; });
document.getElementById('stop').onclick = () => api.send('stop-guests');
