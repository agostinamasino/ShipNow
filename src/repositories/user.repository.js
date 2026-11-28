import User from '../models/User.js';

let emailIndexPromise;

function ensureEmailIndex() {
  if (!emailIndexPromise) {
    emailIndexPromise = User.collection.createIndex({ email: 1 }, { unique: true })
      .catch(cause => {
        emailIndexPromise = undefined;
        // No confundir duplicados previos al crear el índice con el POST actual.
        throw new Error('No se pudo garantizar la unicidad del correo electrónico.', { cause });
      });
  }
  return emailIndexPromise;
}

export async function findAll({ skip, limit }) {
  const filter = {};
  const [data, total] = await Promise.all([
    User.find(filter).sort({ _id: 1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  return { data, total };
}

export function findByEmail(email) {
  return User.findOne({ email });
}

export function findById(id) {
  return User.findById(id).select('_id');
}

export async function create(data) {
  const user = new User(data);
  await user.validate();
  await ensureEmailIndex();
  return user.save();
}
