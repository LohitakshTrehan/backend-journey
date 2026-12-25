package vending;

/**
 * What the machine is doing. IDLE: waiting for a selection. SELECTED: a product is chosen and no
 * money is in yet. PAYING: some money is in, less than the price. DISPENSING: a product is in the
 * tray, waiting to be taken.
 */
public enum State {
    IDLE, SELECTED, PAYING, DISPENSING
}
