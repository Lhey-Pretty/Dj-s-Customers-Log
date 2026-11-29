
      /*
    MIT License
    
    Copyright (c) 2025 Christian I. Cabrera || XianFire Framework
    Mindoro State University - Philippines

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
    */
    
import { Sequelize } from "sequelize";
import { configuration } from "../config/env.js";

// DJ's Customer Logs - Database Connection
// Can connect to database on different devices using DB_HOST in .env
//
// For multi-device setup on SAME Wi-Fi:
// - DB Host laptop: DB_HOST=localhost
// - Other laptops: DB_HOST=<IP of DB Host> (e.g., 192.168.1.100)
// - All use SAME database name: djs_customer_logs
export const sequelize = new Sequelize(
  configuration.db.database,
  configuration.db.user,
  configuration.db.password,
  {
    host: configuration.db.host,
    port: configuration.db.port,
    dialect: "mysql",
    dialectOptions: { connectTimeout: 5000 },
    logging: false
  }
);
