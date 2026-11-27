require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Inicializar Firebase Admin con la variable de entorno FIREBASE_SERVICE_ACCOUNT
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('ERROR CRÍTICO: Falta la variable de entorno FIREBASE_SERVICE_ACCOUNT');
  process.exit(1);
}

let serviceAccount;
try {
  serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
} catch (err) {
  console.error('ERROR CRÍTICO: FIREBASE_SERVICE_ACCOUNT no es un JSON válido:', err.message);
  process.exit(1);
}

// Asegurar que los saltos de línea de la clave privada se interpreten bien en Render
if (serviceAccount.private_key) {
  serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
}

initializeApp({
  credential: cert(serviceAccount)
});

const firestore = getFirestore();
const sorteoDocRef = firestore.collection('sorteo').doc('actual');

const DEFAULT_DB = {
  participantes: [],
  correoDestino: '',
  asignados: [],
  completado: false,
  sorteoId: 'sorteo-inicial'
};

async function readDb() {
  try {
    const doc = await sorteoDocRef.get();
    if (!doc.exists) {
      await sorteoDocRef.set(DEFAULT_DB);
      return { ...DEFAULT_DB };
    }
    const parsed = doc.data() || {};
    return {
      participantes: Array.isArray(parsed.participantes) ? parsed.participantes : [],
      correoDestino: typeof parsed.correoDestino === 'string' ? parsed.correoDestino : '',
      asignados: Array.isArray(parsed.asignados) ? parsed.asignados : [],
      completado: Boolean(parsed.completado),
      sorteoId: typeof parsed.sorteoId === 'string' ? parsed.sorteoId : 'sorteo-inicial'
    };
  } catch (err) {
    console.error('Error leyendo Firestore:', err);
    throw err;
  }
}

async function writeDb(data) {
  await sorteoDocRef.set(data);
}

function generarTextoResultado(asignados, descartado) {
  const lineasAsignados = asignados
    .map((nombre, index) => `${index + 1}. ${nombre}`)
    .join('\n');

  return [
    '================================================',
    'RESCATE DE SORTEO - AMIGO INVISIBLE',
    '================================================',
    '',
    `Lista anónima de las ${asignados.length} personas que ya tienen regalo asignado:`,
    lineasAsignados,
    '',
    '------------------------------------------------',
    'RESULTADO CALCULADO POR DESCARTE:',
    'La persona que le tocó al familiar despistado es:',
    `>>> ${descartado} <<<`,
    '------------------------------------------------',
    ''
  ].join('\n');
}

async function enviarCorreoBrevo(correoDestino, txtContent) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;

  if (!apiKey || !senderEmail) {
    console.warn('Faltan BREVO_API_KEY o BREVO_SENDER_EMAIL en las variables de entorno. No se pudo enviar el correo.');
    return { sent: false, reason: 'Credenciales de Brevo no configuradas' };
  }

  if (!correoDestino) {
    console.warn('No hay correoDestino configurado en la base de datos. No se pudo enviar el correo.');
    return { sent: false, reason: 'Correo de destino no configurado' };
  }

  const base64Attachment = Buffer.from(txtContent, 'utf-8').toString('base64');

  const payload = {
    sender: {
      name: 'Amigo Invisible',
      email: senderEmail
    },
    to: [
      {
        email: correoDestino
      }
    ],
    subject: 'Resultado del Sorteo de Amigo Invisible',
    textContent:
      '¡Todas las respuestas han sido recibidas! Se adjunta el archivo resultado_amigo_invisible.txt con el resultado calculado por descarte.',
    attachment: [
      {
        content: base64Attachment,
        name: 'resultado_amigo_invisible.txt'
      }
    ]
  };

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Brevo API error (${response.status}): ${errorText}`);
  }

  const result = await response.json();
  console.log('Correo enviado correctamente vía Brevo:', result);
  return { sent: true, result };
}

function requireAdmin(req, res, next) {
  const expectedPassword = process.env.ADMIN_PASSWORD;
  if (!expectedPassword) {
    return res.status(500).json({ error: 'ADMIN_PASSWORD no está configurada en el servidor.' });
  }
  const providedPassword = req.headers['x-admin-password'];
  if (!providedPassword || providedPassword !== expectedPassword) {
    return res.status(401).json({ error: 'Contraseña de administrador incorrecta.' });
  }
  next();
}

// --- RUTAS PÚBLICAS ---

app.get('/api/estado', async (req, res) => {
  try {
    const db = await readDb();
    const totalParticipantes = db.participantes.length;
    const respuestasEsperadas = totalParticipantes > 1 ? totalParticipantes - 1 : 0;

    res.json({
      participantes: db.participantes,
      totalParticipantes,
      respuestasEsperadas,
      respuestasRecibidas: db.asignados.length,
      completado: db.completado,
      sorteoId: db.sorteoId
    });
  } catch (err) {
    res.status(500).json({ error: 'Error conectando con la base de datos.' });
  }
});

app.post('/api/votar', async (req, res) => {
  try {
    const { destinatario } = req.body || {};

    if (typeof destinatario !== 'string' || !destinatario.trim()) {
      return res.status(400).json({ error: 'Debes seleccionar a una persona de la lista.' });
    }

    const nombreElegido = destinatario.trim();

    const resultadoTx = await firestore.runTransaction(async (tx) => {
      const doc = await tx.get(sorteoDocRef);
      const parsed = doc.exists ? doc.data() || {} : { ...DEFAULT_DB };
      const db = {
        participantes: Array.isArray(parsed.participantes) ? parsed.participantes : [],
        correoDestino: typeof parsed.correoDestino === 'string' ? parsed.correoDestino : '',
        asignados: Array.isArray(parsed.asignados) ? parsed.asignados : [],
        completado: Boolean(parsed.completado),
        sorteoId: typeof parsed.sorteoId === 'string' ? parsed.sorteoId : 'sorteo-inicial'
      };

      if (db.participantes.length < 2) {
        throw {
          status: 400,
          message: 'El sorteo aún no está listo. Debe haber al menos 2 participantes configurados.'
        };
      }

      if (db.completado) {
        throw {
          status: 409,
          message: 'El sorteo ya se ha completado y no admite más respuestas.'
        };
      }

      if (!db.participantes.includes(nombreElegido)) {
        throw {
          status: 400,
          message: 'La persona seleccionada no pertenece al sorteo.'
        };
      }

      if (db.asignados.includes(nombreElegido)) {
        throw {
          status: 409,
          message:
            'Esa persona ya ha sido registrada por otro participante. Revisa tu selección o avisa al administrador.'
        };
      }

      db.asignados.push(nombreElegido);

      const respuestasEsperadas = db.participantes.length - 1;
      let debeEnviarCorreo = false;
      let txtContent = '';

      if (db.asignados.length >= respuestasEsperadas) {
        db.completado = true;
        const descartado = db.participantes.find((p) => !db.asignados.includes(p));
        txtContent = generarTextoResultado(db.asignados, descartado);
        debeEnviarCorreo = true;
      }

      tx.set(sorteoDocRef, db);
      return { db, debeEnviarCorreo, txtContent };
    });

    let emailStatus = null;
    if (resultadoTx.debeEnviarCorreo) {
      try {
        emailStatus = await enviarCorreoBrevo(
          resultadoTx.db.correoDestino,
          resultadoTx.txtContent
        );
      } catch (err) {
        console.error('Error enviando correo con Brevo:', err);
        emailStatus = { sent: false, reason: err.message };
      }
    }

    res.json({
      ok: true,
      mensaje: '¡Tu respuesta ha sido registrada de forma 100% anónima!',
      completado: resultadoTx.db.completado,
      sorteoId: resultadoTx.db.sorteoId,
      emailEnviado: emailStatus ? emailStatus.sent : undefined
    });
  } catch (err) {
    if (err && err.status && err.message) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error('Error en /api/votar:', err);
    res.status(500).json({ error: 'Error interno al guardar el voto.' });
  }
});

// --- RUTAS DE ADMINISTRADOR ---

app.post('/api/admin/login', (req, res) => {
  const expectedPassword = process.env.ADMIN_PASSWORD;
  if (!expectedPassword) {
    return res.status(500).json({ error: 'ADMIN_PASSWORD no está configurada en el servidor.' });
  }
  const { password } = req.body || {};
  if (!password || password !== expectedPassword) {
    return res.status(401).json({ error: 'Contraseña incorrecta.' });
  }
  res.json({ ok: true });
});

app.get('/api/admin/estado', requireAdmin, async (req, res) => {
  try {
    const db = await readDb();
    const totalParticipantes = db.participantes.length;
    const respuestasEsperadas = totalParticipantes > 1 ? totalParticipantes - 1 : 0;

    res.json({
      participantes: db.participantes,
      correoDestino: db.correoDestino,
      totalParticipantes,
      respuestasEsperadas,
      respuestasRecibidas: db.asignados.length,
      completado: db.completado,
      sorteoId: db.sorteoId
    });
  } catch (err) {
    res.status(500).json({ error: 'Error leyendo el estado del sorteo.' });
  }
});

app.put('/api/admin/config', requireAdmin, async (req, res) => {
  try {
    const { participantes, correoDestino } = req.body || {};
    const db = await readDb();

    if (!Array.isArray(participantes)) {
      return res.status(400).json({ error: 'La lista de participantes debe ser un array.' });
    }

    const limpios = [];
    const vistos = new Set();
    for (const item of participantes) {
      if (typeof item !== 'string') continue;
      const nombre = item.trim();
      if (!nombre) continue;
      const clave = nombre.toLowerCase();
      if (!vistos.has(clave)) {
        vistos.add(clave);
        limpios.push(nombre);
      }
    }

    if (db.asignados.length > 0) {
      const faltaAlgunAsignado = db.asignados.some((a) => !limpios.includes(a));
      if (faltaAlgunAsignado) {
        return res.status(400).json({
          error: 'Hay respuestas en curso y no puedes eliminar participantes ya registrados. Reinicia el sorteo primero si necesitas cambiar nombres existentes.'
        });
      }
    }

    const correoLimpio = typeof correoDestino === 'string' ? correoDestino.trim() : '';
    if (correoLimpio && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoLimpio)) {
      return res.status(400).json({ error: 'El correo electrónico de destino no tiene un formato válido.' });
    }

    db.participantes = limpios;
    db.correoDestino = correoLimpio;
    if (db.participantes.length < 2) {
      db.completado = false;
    }

    await writeDb(db);

    const totalParticipantes = db.participantes.length;
    res.json({
      ok: true,
      participantes: db.participantes,
      correoDestino: db.correoDestino,
      totalParticipantes,
      respuestasEsperadas: totalParticipantes > 1 ? totalParticipantes - 1 : 0,
      respuestasRecibidas: db.asignados.length,
      completado: db.completado,
      sorteoId: db.sorteoId
    });
  } catch (err) {
    console.error('Error en /api/admin/config:', err);
    res.status(500).json({ error: 'Error guardando la configuración.' });
  }
});

app.post('/api/admin/reiniciar', requireAdmin, async (req, res) => {
  try {
    const db = await readDb();
    db.asignados = [];
    db.completado = false;
    db.sorteoId = `sorteo-${Date.now()}`;
    await writeDb(db);

    const totalParticipantes = db.participantes.length;
    res.json({
      ok: true,
      participantes: db.participantes,
      correoDestino: db.correoDestino,
      totalParticipantes,
      respuestasEsperadas: totalParticipantes > 1 ? totalParticipantes - 1 : 0,
      respuestasRecibidas: 0,
      completado: false,
      sorteoId: db.sorteoId
    });
  } catch (err) {
    console.error('Error en /api/admin/reiniciar:', err);
    res.status(500).json({ error: 'Error reiniciando el sorteo.' });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor backend escuchando en http://localhost:${PORT}`);
});