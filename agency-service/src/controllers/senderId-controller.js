import SenderId from '../models/SenderId.js';

// Create Sender ID
export const createSenderId = async (req, res) => {
  try {
    const { sender_id, name, description, agent_id } = req.body;
    const sender = await SenderId.create({ sender_id, name, description, agent_id });
    res.status(201).json({ success: true, data: sender });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get all Sender IDs
export const getAllSenderIds = async (req, res) => {
  try {
    const senders = await SenderId.findAll();
    res.json({ success: true, data: senders });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Get Sender ID by id
export const getSenderIdById = async (req, res) => {
  try {
    const sender = await SenderId.findByPk(req.params.id);
    if (!sender) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, data: sender });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Update Sender ID
export const updateSenderId = async (req, res) => {
  try {
    const { sender_id, name, description, agent_id } = req.body;
    const [updated] = await SenderId.update(
      { sender_id, name, description, agent_id },
      { where: { id: req.params.id } }
    );
    if (!updated) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, message: 'Updated successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Delete Sender ID
export const deleteSenderId = async (req, res) => {
  try {
    const deleted = await SenderId.destroy({ where: { id: req.params.id } });
    if (!deleted) return res.status(404).json({ success: false, message: 'Not found' });
    res.json({ success: true, message: 'Deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
