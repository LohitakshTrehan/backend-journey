// The same bus on Kafka (Chapter 26, week 2), with KafkaJS. A topic is split into partitions; each
// event's key picks its partition, and Kafka keeps order only within a partition, so the key is the
// note's id: one note's events stay in order. A consumer group shares the partitions among its
// consumers, and each consumer commits the offset it has handled up to.
import { Kafka, logLevel } from 'kafkajs';

export function createKafkaBus({ brokers, topic = 'notes.events', partitions = 3, clientId = 'notes', log = console.log }) {
  const kafka = new Kafka({ clientId, brokers, logLevel: logLevel.NOTHING });
  const producer = kafka.producer();
  let connected = false;

  // Creates the topic if it's missing. Safe to call every time.
  async function setup() {
    const admin = kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: partitions }], waitForLeaders: true });
    } finally {
      await admin.disconnect();
    }
  }

  // Sends the events, keyed by note id, and resolves once Kafka has stored them all.
  async function publish(events) {
    if (events.length === 0) return;
    if (!connected) { await producer.connect(); connected = true; }
    // TODO: one producer.send({ topic, messages }) with a message per event: its key is the
    // note's id, and its value the event as JSON.
    throw new Error('TODO: publish');
  }


  // Calls handler(event) for each event, and commits its offset only after the handler resolves:
  // at-least-once. A handler that throws commits nothing and pauses its partition, so that
  // partition's later events wait too (their order matters); after a restart, they all come back.
  async function subscribe({ group, handler }) {
    const consumer = kafka.consumer({ groupId: group });
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });
    const stuck = new Set();
    await consumer.run({
      autoCommit: false,
      eachMessage: async ({ partition, message, pause }) => {
        if (stuck.has(partition)) return;
        // TODO: parse message.value (a Buffer) as JSON, and await handler(event). Then commit the
        // offset of the next message to read: consumer.commitOffsets([{ topic, partition, offset }]),
        // where offset is message.offset + 1, as a string (offsets are strings: use BigInt).
        // If the handler throws: commit nothing, add the partition to `stuck`, call pause(), and log.
        throw new Error('TODO: eachMessage');
      },

    });
    return { stop: () => consumer.disconnect() };
  }

  // Deletes the topic and everything in it.
  async function destroy() {
    const admin = kafka.admin();
    await admin.connect();
    try {
      await admin.deleteTopics({ topics: [topic] });
    } finally {
      await admin.disconnect();
    }
  }

  async function close() {
    if (connected) await producer.disconnect();
    connected = false;
  }

  return { setup, publish, subscribe, destroy, close };
}
