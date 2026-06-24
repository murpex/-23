-- Таблица пользователей (добавлено поле car_class)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  fio TEXT,
  phone TEXT,
  email TEXT,
  car_class TEXT   -- для водителей: класс авто
);

-- Таблица заказов (без изменений)
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  driver_id INTEGER,
  car_class TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'новый',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (driver_id) REFERENCES users(id)
);

-- Начальные данные (admin, user, driver с классом)
INSERT INTO users (username, password, role, fio, phone, email, car_class)
VALUES 
  ('admin', 'admin', 'admin', 'Администратор', '+7(999)111-22-33', 'admin@taxi.ru', NULL),
  ('user', 'user', 'user', 'Иванов Иван', '+7(999)444-55-66', 'user@taxi.ru', NULL),
  ('driver', 'driver', 'driver', 'Петров Пётр', '+7(999)777-88-99', 'driver@taxi.ru', 'Эконом')
ON CONFLICT(username) DO NOTHING;

-- Тестовые заказы (без изменений)
INSERT INTO orders (user_id, driver_id, car_class, description, status)
VALUES 
  (2, 3, 'Эконом', 'Поездка от вокзала до отеля', 'новый'),
  (2, NULL, 'Комфорт', 'Аэропорт Шереметьево', 'в пути')
ON CONFLICT DO NOTHING;