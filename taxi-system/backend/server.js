require('dotenv').config({ path: '../.env' });
const express = require('express');
const session = require('express-session');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'default-secret';

// ----- База данных -----
const dbPath = path.join(__dirname, 'taxi.db');
const db = new sqlite3.Database(dbPath);

function initDB() {
  const sql = fs.readFileSync(path.join(__dirname, 'database.sql'), 'utf8');
  db.exec(sql, (err) => {
    if (err) {
      console.error('Ошибка инициализации БД:', err.message);
    } else {
      console.log('База данных инициализирована (таблицы созданы, тестовые пользователи добавлены)');
    }
    // Добавляем недостающие колонки (для обратной совместимости)
    db.all("PRAGMA table_info(users)", (err, columns) => {
      if (err || !columns || !Array.isArray(columns)) {
        console.error('Не удалось получить структуру таблицы users');
        return;
      }
      const colNames = columns.map(c => c.name);
      if (!colNames.includes('car_class')) {
        db.run("ALTER TABLE users ADD COLUMN car_class TEXT", (err) => {
          if (err) console.error('Не удалось добавить колонку car_class в users:', err.message);
          else console.log('Колонка car_class добавлена в users');
        });
      }
    });

    db.all("PRAGMA table_info(orders)", (err, columns) => {
      if (err || !columns || !Array.isArray(columns)) {
        console.error('Не удалось получить структуру таблицы orders');
        return;
      }
      const colNames = columns.map(c => c.name);
      if (!colNames.includes('car_class')) {
        db.run("ALTER TABLE orders ADD COLUMN car_class TEXT NOT NULL DEFAULT 'Эконом'", (err) => {
          if (err) console.error('Не удалось добавить колонку car_class в orders:', err.message);
          else console.log('Колонка car_class добавлена в orders');
        });
      }
      if (!colNames.includes('updated_at')) {
        db.run("ALTER TABLE orders ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP", (err) => {
          if (err) console.error('Не удалось добавить колонку updated_at:', err.message);
          else console.log('Колонка updated_at добавлена в orders');
        });
      }
      if (!colNames.includes('driver_id')) {
        db.run("ALTER TABLE orders ADD COLUMN driver_id INTEGER REFERENCES users(id)", (err) => {
          if (err) console.error('Не удалось добавить колонку driver_id:', err.message);
          else console.log('Колонка driver_id добавлена в orders');
        });
      }
    });
  });
}
initDB();

// ----- Вспомогательные функции -----
function getUserByUsername(username, callback) {
  db.get(`SELECT * FROM users WHERE username = ?`, [username], callback);
}
function getUserById(id, callback) {
  db.get(`SELECT id, username, role, fio, phone, email, car_class FROM users WHERE id = ?`, [id], callback);
}
function updateUser(id, fio, phone, email, callback) {
  db.run(`UPDATE users SET fio = ?, phone = ?, email = ? WHERE id = ?`, [fio, phone, email, id], callback);
}
function getAllUsers(callback) {
  db.all(`SELECT id, username, role, fio, phone, email, car_class FROM users`, callback);
}
function deleteUser(id, callback) {
  db.run(`DELETE FROM users WHERE id = ?`, [id], callback);
}
function getDrivers(callback) {
  db.all(`SELECT id, username, fio, phone, car_class FROM users WHERE role = 'driver'`, callback);
}
function addDriver(username, password, fio, phone, car_class, callback) {
  const stmt = db.prepare(`
    INSERT INTO users (username, password, role, fio, phone, car_class)
    VALUES (?, ?, 'driver', ?, ?, ?)
  `);
  stmt.run(username, password, fio, phone, car_class, function(err) {
    stmt.finalize();
    callback(err, this.lastID);
  });
}
function deleteDriver(id, callback) {
  db.run(`DELETE FROM users WHERE id = ? AND role = 'driver'`, [id], callback);
}
function createOrder(userId, driverId, carClass, description, callback) {
  const stmt = db.prepare(`
    INSERT INTO orders (user_id, driver_id, car_class, description, status)
    VALUES (?, ?, ?, ?, 'новый')
  `);
  stmt.run(userId, driverId, carClass, description, function(err) {
    stmt.finalize();
    callback(err, this.lastID);
  });
}
function getOrdersByUser(userId, callback) {
  db.all(`
    SELECT o.*, u.fio as user_fio, d.fio as driver_fio
    FROM orders o
    LEFT JOIN users u ON o.user_id = u.id
    LEFT JOIN users d ON o.driver_id = d.id
    WHERE o.user_id = ?
    ORDER BY o.created_at DESC
  `, [userId], callback);
}
function getAllOrders(callback) {
  db.all(`
    SELECT o.*, u.fio as user_fio, d.fio as driver_fio
    FROM orders o
    LEFT JOIN users u ON o.user_id = u.id
    LEFT JOIN users d ON o.driver_id = d.id
    ORDER BY o.created_at DESC
  `, callback);
}
function updateOrderStatus(orderId, status, callback) {
  db.run(`UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [status, orderId], callback);
}
function getOrderById(orderId, callback) {
  db.get(`SELECT * FROM orders WHERE id = ?`, [orderId], callback);
}
// Новая функция – удаление заказа
function deleteOrder(orderId, callback) {
  db.run(`DELETE FROM orders WHERE id = ?`, [orderId], callback);
}
function getStats(callback) {
  db.get(`
    SELECT 
      (SELECT COUNT(*) FROM orders) AS total_orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'новый') AS new_orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'в пути') AS in_progress,
      (SELECT COUNT(*) FROM orders WHERE status = 'приехал') AS arrived,
      (SELECT COUNT(*) FROM orders WHERE status = 'завершён') AS completed,
      (SELECT COUNT(*) FROM users WHERE role = 'driver') AS total_drivers,
      (SELECT COUNT(*) FROM users WHERE role = 'user') AS total_users
  `, callback);
}

// ----- Middleware -----
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 3600000 }
}));

// ----- API маршруты -----
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Введите логин и пароль' });
  getUserByUsername(username, (err, user) => {
    if (err || !user || user.password !== password) {
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }
    req.session.userId = user.id;
    req.session.role = user.role;
    res.json({ id: user.id, username: user.username, role: user.role, fio: user.fio, phone: user.phone, email: user.email, car_class: user.car_class });
  });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

app.get('/api/session', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
  getUserById(req.session.userId, (err, user) => {
    if (err || !user) return res.status(401).json({ error: 'Сессия недействительна' });
    res.json(user);
  });
});

app.get('/api/profile', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
  getUserById(req.session.userId, (err, user) => {
    if (err || !user) return res.status(404).json({ error: 'Пользователь не найден' });
    res.json(user);
  });
});

app.put('/api/profile', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
  const { fio, phone, email } = req.body;
  updateUser(req.session.userId, fio, phone, email, (err) => {
    if (err) return res.status(500).json({ error: 'Ошибка обновления' });
    res.json({ success: true });
  });
});

// ----- Водители (админ) -----
app.get('/api/drivers', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  getDrivers((err, drivers) => {
    if (err) return res.status(500).json({ error: 'Ошибка получения списка водителей' });
    res.json(drivers);
  });
});

app.post('/api/drivers', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  const { username, password, fio, phone, car_class } = req.body;
  if (!username || !password || !fio || !phone || !car_class) {
    return res.status(400).json({ error: 'Заполните все поля' });
  }
  getUserByUsername(username, (err, existing) => {
    if (err) return res.status(500).json({ error: 'Ошибка проверки логина' });
    if (existing) return res.status(400).json({ error: 'Логин уже занят' });
    addDriver(username, password, fio, phone, car_class, (err, id) => {
      if (err) return res.status(500).json({ error: 'Ошибка добавления водителя' });
      res.json({ success: true, id });
    });
  });
});

app.delete('/api/drivers/:id', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  const id = parseInt(req.params.id);
  if (id === req.session.userId) return res.status(400).json({ error: 'Нельзя удалить самого себя' });
  deleteDriver(id, (err) => {
    if (err) return res.status(500).json({ error: 'Ошибка удаления водителя' });
    res.json({ success: true });
  });
});

// ----- Заказы -----
app.post('/api/orders', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
  const { driver_id, car_class, description } = req.body;
  if (!car_class || !description) return res.status(400).json({ error: 'Заполните все поля' });
  if (driver_id) {
    getUserById(driver_id, (err, driver) => {
      if (err || !driver || driver.role !== 'driver') {
        return res.status(400).json({ error: 'Выбран недействительный водитель' });
      }
      createOrder(req.session.userId, driver_id, car_class, description, (err, orderId) => {
        if (err) return res.status(500).json({ error: 'Ошибка создания заказа' });
        res.json({ success: true, orderId });
      });
    });
  } else {
    createOrder(req.session.userId, null, car_class, description, (err, orderId) => {
      if (err) return res.status(500).json({ error: 'Ошибка создания заказа' });
      res.json({ success: true, orderId });
    });
  }
});

app.get('/api/orders/my', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
  getOrdersByUser(req.session.userId, (err, orders) => {
    if (err) return res.status(500).json({ error: 'Ошибка получения заказов' });
    res.json(orders);
  });
});

app.get('/api/orders', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  getAllOrders((err, orders) => {
    if (err) return res.status(500).json({ error: 'Ошибка получения заказов' });
    res.json(orders);
  });
});

app.put('/api/orders/:id/status', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  const orderId = parseInt(req.params.id);
  const { status } = req.body;
  const allowed = ['новый', 'в пути', 'приехал', 'завершён'];
  if (!status || !allowed.includes(status)) {
    return res.status(400).json({ error: 'Недопустимый статус' });
  }
  getOrderById(orderId, (err, order) => {
    if (err || !order) return res.status(404).json({ error: 'Заказ не найден' });
    updateOrderStatus(orderId, status, (err) => {
      if (err) return res.status(500).json({ error: 'Ошибка обновления статуса' });
      res.json({ success: true });
    });
  });
});

// ----- НОВЫЙ МАРШРУТ: УДАЛЕНИЕ ЗАКАЗА (только админ) -----
app.delete('/api/orders/:id', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  const orderId = parseInt(req.params.id);
  getOrderById(orderId, (err, order) => {
    if (err || !order) {
      return res.status(404).json({ error: 'Заказ не найден' });
    }
    deleteOrder(orderId, (err) => {
      if (err) {
        return res.status(500).json({ error: 'Ошибка удаления заказа' });
      }
      res.json({ success: true });
    });
  });
});

// ----- Пользователи (админ) -----
app.get('/api/users', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  getAllUsers((err, users) => {
    if (err) return res.status(500).json({ error: 'Ошибка получения списка' });
    res.json(users);
  });
});

app.delete('/api/users/:id', (req, res) => {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  const id = parseInt(req.params.id);
  if (id === req.session.userId) return res.status(400).json({ error: 'Нельзя удалить самого себя' });
  deleteUser(id, (err) => {
    if (err) return res.status(500).json({ error: 'Ошибка удаления' });
    res.json({ success: true });
  });
});

app.get('/api/stats', (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
  getStats((err, stats) => {
    if (err) return res.status(500).json({ error: 'Ошибка получения статистики' });
    res.json(stats);
  });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен на http://localhost:${PORT}`);
});